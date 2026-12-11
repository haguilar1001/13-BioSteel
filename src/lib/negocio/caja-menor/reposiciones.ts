// ==========================================================
// Caja menor Bink — reposiciones de fondos fijos RP-AAAA-NNN (fase 2).
//
// SOLICITADA → APROBADA → PAGADA, o RECHAZADA / ANULADA (liberan los gastos).
// - Solicitar: la responsable del fondo, o Contabilidad por ella
//   (cajamenor.gestionar o cajamenor.revisar). Agrupa gastos APROBADOS sin
//   reposición vigente (por omisión, todos los del fondo). En el fondo
//   principal entran además las legalizaciones aprobadas de anticipos (las
//   repone la empresa a la tarjeta madre).
// - Aprobar / rechazar: cajamenor.revisar; nadie aprueba la de su propio fondo
//   ni la que solicitó.
// - Registrar el pago: cajamenor.gestionar; igual que aprobar, nadie registra el
//   pago de la reposición de su propio fondo ni de una que solicitó. El pago (fecha, valor = total,
//   referencia, comprobante, origen) se guarda EN la reposición: no es una
//   TransferenciaCajaMenor, así que nunca aparece como anticipo por legalizar.
//   Origen: siempre la cuenta bancaria de la empresa (TARJETA_MADRE queda prohibido).
// - La reposición guarda la responsable del fondo al solicitarla (titularId): con
//   ella se decide el acceso de "lo propio" a la reposición y a su comprobante.
// - Anular: SOLICITADA (responsable, solicitante o Contabilidad) o APROBADA (Contabilidad).
// - Consecutivo por año de solicitud (Bogotá), máximo + 1 bajo el lock del módulo.
// - Avisos REPOSICION_* en la misma transacción.
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { prisma } from "@/lib/db";
import type { HojaExport } from "@/lib/xlsx-export";
import { puede } from "@/lib/rbac/authorize";
import { conBloqueo, exigir, titularDeUsuario, type Tx } from "./acceso";
import type { ArchivoValidado } from "./archivos";
import { avisoReposicion, type DatosReposicionAviso, type TipoAvisoReposicion } from "./avisos-reglas";
import { encolarAviso } from "./avisos";
import { SELECT_SOPORTE, exigirDuenioOVerTodo, veTodo, type SoporteVista } from "./consultas";
import { saldoDeFondo } from "./fondos";
import {
  ETIQUETA_ESTADO_REPOSICION, ETIQUETA_ORIGEN_PAGO, esElegibleParaReposicion, formatoReposicion, pagoReposicionSchema, siguienteNumeroReposicion, solicitudReposicionSchema,
  validarAnulacionReposicion, validarAprobacionReposicion, validarGastosReposicion, validarPagoReposicion, validarRechazoReposicion,
  type EstadoReposicion, type GastoParaReposicion, type PagoReposicionInput, type SolicitudReposicionInput,
} from "./fondos-reglas";
import { ETIQUETA_TIPO_SOPORTE, ErrorCajaMenor, motivoSchema, parsear, type TipoSoporte } from "./reglas";
import { fechaDb, fechaIso, hoyBogota, type EstadoSoporte } from "./saldos";

const esContabilidad = async (u: UsuarioConRol): Promise<boolean> =>
  (await puede(u, "cajamenor.revisar")) || (await puede(u, "cajamenor.gestionar"));

/** Filtro de gastos elegibles (ver esElegibleParaReposicion). */
function whereElegibles(fondo: { id: number; esPrincipal: boolean }): Prisma.SoporteCajaMenorWhereInput {
  return {
    estado: "APROBADO", reposicionId: null,
    OR: [{ fondoId: fondo.id }, ...(fondo.esPrincipal ? [{ fondoId: null, aplicaciones: { some: {} } }] : [])],
  };
}

async function cargarFondo(db: Tx | typeof prisma, fondoId: number) {
  return db.fondoCajaMenor.findUnique({
    where: { id: fondoId },
    select: { id: true, nombre: true, ciudad: true, monto: true, umbralPct: true, esPrincipal: true, titularId: true, titular: { select: { nombre: true, usuarioId: true } } },
  });
}

/** Gastos que puede incluir una reposición del fondo (los más antiguos primero). La responsable o quien ve todo. */
export async function gastosParaReposicion(usuario: UsuarioConRol, fondoId: number): Promise<SoporteVista[]> {
  const f = await cargarFondo(prisma, fondoId);
  await exigirDuenioOVerTodo(usuario, f?.titularId ?? null, "El fondo");
  return prisma.soporteCajaMenor.findMany({ where: whereElegibles(f!), select: SELECT_SOPORTE, orderBy: [{ fechaGasto: "asc" }, { id: "asc" }] });
}

// ---------------- Datos del aviso ----------------

async function datosReposicionAviso(tx: Tx, reposicionId: number, extra: Partial<DatosReposicionAviso> = {}): Promise<DatosReposicionAviso> {
  const r = await tx.reposicionCajaMenor.findUniqueOrThrow({
    where: { id: reposicionId },
    select: {
      id: true, consecutivo: true, estado: true, total: true, nSoportes: true, observacion: true, motivoRechazo: true,
      fechaPago: true, valorPagado: true, refPago: true, origenPago: true, solicitadaPor: { select: { nombre: true } },
      fondo: { select: { id: true, nombre: true, ciudad: true, monto: true, umbralPct: true, esPrincipal: true, titularId: true, titular: { select: { nombre: true } } } },
    },
  });
  const saldo = await saldoDeFondo(tx, r.fondo);
  return {
    reposicionId: r.id, consecutivo: r.consecutivo, estado: r.estado, fondoId: r.fondo.id, fondo: r.fondo.nombre, ciudad: r.fondo.ciudad,
    esPrincipal: r.fondo.esPrincipal, titularId: r.fondo.titularId, titular: r.fondo.titular.nombre, total: r.total, nSoportes: r.nSoportes,
    solicitadaPor: r.solicitadaPor?.nombre ?? null, observacion: r.observacion,
    ...(r.estado === "RECHAZADA" ? { motivo: r.motivoRechazo ?? "" } : {}),
    ...(r.estado === "PAGADA" && r.fechaPago
      ? { pago: { fecha: fechaIso(r.fechaPago), valor: r.valorPagado ?? r.total, referencia: r.refPago, origen: r.origenPago } } : {}),
    disponibleFondo: saldo.disponible,
    ...extra,
  };
}

async function avisar(tx: Tx, tipo: TipoAvisoReposicion, reposicionId: number): Promise<void> {
  await encolarAviso(tx, avisoReposicion(tipo, await datosReposicionAviso(tx, reposicionId), hoyBogota()));
}

// ---------------- Solicitar ----------------

export interface ResultadoReposicion {
  reposicionId: number;
  consecutivo: string;
  total: number;
  nSoportes: number;
}

/**
 * Solicita la reposición de un fondo. `soporteIds` vacío/omitido = todos los
 * gastos aprobados sin reponer. Todo o nada.
 */
export async function solicitarReposicion(usuario: UsuarioConRol, input: SolicitudReposicionInput, ip?: string | null): Promise<ResultadoReposicion> {
  const d = parsear(solicitudReposicionSchema, input);
  const contab = (await puede(usuario, "cajamenor.gestionar")) || (await puede(usuario, "cajamenor.revisar"));
  const r = await conBloqueo(async (tx) => {
    const fondo = await cargarFondo(tx, d.fondoId);
    if (!fondo || (fondo.titular.usuarioId !== usuario.id && !contab)) throw new ErrorCajaMenor("El fondo no existe.");
    const elegibles = await tx.soporteCajaMenor.findMany({
      where: d.soporteIds && d.soporteIds.length > 0 ? { id: { in: d.soporteIds } } : whereElegibles(fondo),
      select: { id: true, estado: true, reposicionId: true, fondoId: true, valor: true, _count: { select: { aplicaciones: true } } },
      orderBy: [{ fechaGasto: "asc" }, { id: "asc" }],
    });
    const gastos: GastoParaReposicion[] = elegibles.map((s) => ({
      id: s.id, estado: s.estado as EstadoSoporte, reposicionId: s.reposicionId, fondoId: s.fondoId, esAnticipo: s._count.aplicaciones > 0, valor: s.valor,
    }));
    const ids = d.soporteIds && d.soporteIds.length > 0 ? d.soporteIds : gastos.filter((g) => esElegibleParaReposicion(g, fondo)).map((g) => g.id);
    const { total } = validarGastosReposicion(ids, gastos, fondo);
    const anio = Number(hoyBogota().slice(0, 4));
    const max = await tx.reposicionCajaMenor.aggregate({ where: { anio }, _max: { numero: true } });
    const numero = siguienteNumeroReposicion(max._max.numero);
    const consecutivo = formatoReposicion(anio, numero);
    const porId = new Map(gastos.map((g) => [g.id, g]));
    const rep = await tx.reposicionCajaMenor.create({
      data: {
        consecutivo, anio, numero, fondoId: fondo.id, titularId: fondo.titularId, total, nSoportes: ids.length, observacion: d.observacion ?? null,
        solicitadaPorId: usuario.id, items: { create: ids.map((i) => ({ soporteId: i, valor: porId.get(i)!.valor })) },
      },
    });
    const upd = await tx.soporteCajaMenor.updateMany({ where: { id: { in: ids }, estado: "APROBADO", reposicionId: null }, data: { reposicionId: rep.id } });
    if (upd.count !== ids.length) throw new ErrorCajaMenor("Algún gasto cambió mientras se solicitaba la reposición; recargue la página.");
    await avisar(tx, "REPOSICION_SOLICITADA", rep.id);
    return { reposicionId: rep.id, consecutivo, total, nSoportes: ids.length, fondo: fondo.nombre, soporteIds: ids };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.reposicion.solicitar", entidad: "ReposicionCajaMenor", entidadId: r.reposicionId, ip,
    valorNuevo: { ...r, observacion: d.observacion ?? null },
  });
  return { reposicionId: r.reposicionId, consecutivo: r.consecutivo, total: r.total, nSoportes: r.nSoportes };
}

// ---------------- Transiciones ----------------

async function cargarParaTransicion(tx: Tx, reposicionId: number) {
  const r = await tx.reposicionCajaMenor.findUnique({
    where: { id: reposicionId },
    select: {
      id: true, consecutivo: true, estado: true, total: true, solicitadaPorId: true, solicitadaEn: true,
      titular: { select: { usuarioId: true } },
      fondo: { select: { esPrincipal: true, titular: { select: { usuarioId: true } } } },
    },
  });
  if (!r) throw new ErrorCajaMenor("La reposición no existe.");
  return {
    ...r, estado: r.estado as EstadoReposicion,
    trans: { estado: r.estado as EstadoReposicion, solicitadaPorId: r.solicitadaPorId, responsableUsuarioId: r.fondo.titular.usuarioId, titularUsuarioId: r.titular.usuarioId },
  };
}

/** Contabilidad aprueba una reposición SOLICITADA. Requiere cajamenor.revisar. */
export async function aprobarReposicion(usuario: UsuarioConRol, reposicionId: number, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.revisar");
  const c = await conBloqueo(async (tx) => {
    const r = await cargarParaTransicion(tx, reposicionId);
    validarAprobacionReposicion(r.trans, usuario.id);
    await tx.reposicionCajaMenor.update({ where: { id: reposicionId }, data: { estado: "APROBADA", aprobadaPorId: usuario.id, aprobadaEn: new Date() } });
    await avisar(tx, "REPOSICION_APROBADA", reposicionId);
    return r.consecutivo;
  });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.reposicion.aprobar", entidad: "ReposicionCajaMenor", entidadId: reposicionId, ip, valorNuevo: { consecutivo: c, estado: "APROBADA" } });
}

async function liberar(tx: Tx, reposicionId: number): Promise<number> {
  return (await tx.soporteCajaMenor.updateMany({ where: { reposicionId }, data: { reposicionId: null } })).count;
}

/** Contabilidad rechaza una SOLICITADA con motivo: sus gastos quedan libres para otra solicitud. Requiere cajamenor.revisar. */
export async function rechazarReposicion(usuario: UsuarioConRol, reposicionId: number, motivo: string, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.revisar");
  const m = parsear(motivoSchema, motivo);
  const c = await conBloqueo(async (tx) => {
    const r = await cargarParaTransicion(tx, reposicionId);
    validarRechazoReposicion(r.trans);
    await tx.reposicionCajaMenor.update({ where: { id: reposicionId }, data: { estado: "RECHAZADA", rechazadaPorId: usuario.id, rechazadaEn: new Date(), motivoRechazo: m } });
    const n = await liberar(tx, reposicionId);
    await avisar(tx, "REPOSICION_RECHAZADA", reposicionId);
    return { consecutivo: r.consecutivo, liberados: n };
  });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.reposicion.rechazar", entidad: "ReposicionCajaMenor", entidadId: reposicionId, ip, valorNuevo: { ...c, motivo: m } });
}

/** Anula una reposición no pagada con motivo (ver validarAnulacionReposicion). Libera los gastos; no avisa. */
export async function anularReposicion(usuario: UsuarioConRol, reposicionId: number, motivo: string, ip?: string | null): Promise<void> {
  const m = parsear(motivoSchema, motivo);
  const contab = await esContabilidad(usuario);
  const c = await conBloqueo(async (tx) => {
    const r = await cargarParaTransicion(tx, reposicionId);
    validarAnulacionReposicion(r.trans, usuario.id, contab);
    await tx.reposicionCajaMenor.update({ where: { id: reposicionId }, data: { estado: "ANULADA", anuladaPorId: usuario.id, anuladaEn: new Date(), motivoAnulacion: m } });
    return { consecutivo: r.consecutivo, estadoAnterior: r.estado, liberados: await liberar(tx, reposicionId) };
  });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.reposicion.anular", entidad: "ReposicionCajaMenor", entidadId: reposicionId, ip, valorNuevo: { ...c, motivo: m } });
}

/**
 * Registra el pago (transferencia de reposición) de una APROBADA: queda
 * PAGADA, sus gastos quedan repuestos y el disponible del fondo vuelve.
 * `comprobante` opcional (validarArchivo). Requiere cajamenor.gestionar.
 */
export async function pagarReposicion(
  usuario: UsuarioConRol,
  reposicionId: number,
  input: PagoReposicionInput,
  comprobante: ArchivoValidado | null = null,
  ip?: string | null,
): Promise<{ disponibleFondo: number }> {
  await exigir(usuario, "cajamenor.gestionar");
  const p = parsear(pagoReposicionSchema, input);
  const r = await conBloqueo(async (tx) => {
    const rep = await cargarParaTransicion(tx, reposicionId);
    validarPagoReposicion(
      { ...rep.trans, total: rep.total, fechaSolicitud: hoyBogota(rep.solicitadaEn) },
      { fechaPago: p.fechaPago, valor: p.valor, origenPago: p.origenPago }, hoyBogota(), usuario.id,
    );
    await tx.reposicionCajaMenor.update({
      where: { id: reposicionId },
      data: {
        estado: "PAGADA", fechaPago: fechaDb(p.fechaPago), valorPagado: p.valor, refPago: p.refPago ?? null, origenPago: p.origenPago,
        pagoPorId: usuario.id, pagoRegistradoEn: new Date(),
      },
    });
    if (comprobante) await tx.archivoCajaMenor.create({ data: { reposicionId, ...comprobante, subidoPorId: usuario.id } });
    const datos = await datosReposicionAviso(tx, reposicionId);
    await encolarAviso(tx, avisoReposicion("REPOSICION_PAGADA", datos, hoyBogota()));
    return { consecutivo: rep.consecutivo, disponibleFondo: datos.disponibleFondo };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.reposicion.pagar", entidad: "ReposicionCajaMenor", entidadId: reposicionId, ip,
    valorNuevo: { consecutivo: r.consecutivo, ...p, comprobante: comprobante ? { nombre: comprobante.nombreArchivo, mime: comprobante.mime, tamano: comprobante.tamano } : null },
  });
  return { disponibleFondo: r.disponibleFondo };
}

// ---------------- Consultas ----------------

const SELECT_REPOSICION = {
  id: true, consecutivo: true, estado: true, total: true, nSoportes: true, observacion: true,
  solicitadaEn: true, aprobadaEn: true, rechazadaEn: true, motivoRechazo: true, anuladaEn: true, motivoAnulacion: true,
  origenPago: true, fechaPago: true, valorPagado: true, refPago: true, pagoRegistradoEn: true,
  titularId: true,
  solicitadaPor: { select: { nombre: true } }, aprobadaPor: { select: { nombre: true } }, pagoPor: { select: { nombre: true } },
  rechazadaPor: { select: { nombre: true } }, anuladaPor: { select: { nombre: true } },
  fondo: { select: { id: true, nombre: true, ciudad: true, esPrincipal: true, titularId: true, titular: { select: { nombre: true } } } },
  comprobante: { select: { id: true, nombreArchivo: true, mime: true } },
} satisfies Prisma.ReposicionCajaMenorSelect;

type FilaReposicion = Prisma.ReposicionCajaMenorGetPayload<{ select: typeof SELECT_REPOSICION }>;

export interface ReposicionVista extends Omit<FilaReposicion, "fechaPago"> {
  fechaPago: string | null;
  /** Comprobante: obtenerArchivo(u, "reposicion", id). */
  tieneComprobante: boolean;
}

const aVistaRep = (r: FilaReposicion): ReposicionVista => ({ ...r, fechaPago: r.fechaPago ? fechaIso(r.fechaPago) : null, tieneComprobante: r.comprobante != null });

export interface FiltrosReposiciones {
  fondoId?: number;
  estado?: EstadoReposicion;
}

/** Reposiciones (más recientes primero). La responsable ve las que solicitó como tal (titularId de la reposición); quien ve todo, todas. */
export async function listarReposiciones(usuario: UsuarioConRol, f: FiltrosReposiciones = {}): Promise<ReposicionVista[]> {
  let titularId: number | undefined;
  if (!(await veTodo(usuario))) {
    const t = await titularDeUsuario(usuario.id);
    if (!t) return [];
    titularId = t.id;
  }
  const filas = await prisma.reposicionCajaMenor.findMany({
    where: {
      ...(f.fondoId ? { fondoId: f.fondoId } : {}), ...(f.estado ? { estado: f.estado } : {}),
      ...(titularId ? { titularId } : {}),
    },
    select: SELECT_REPOSICION, orderBy: { id: "desc" }, take: 1000,
  });
  return filas.map(aVistaRep);
}

export interface DetalleReposicion {
  reposicion: ReposicionVista;
  /** Foto fija de lo solicitado (valor al solicitar) con el soporte actual. */
  items: { valor: number; soporte: SoporteVista }[];
}

/** Detalle con sus gastos. La responsable del fondo o quien ve todo. */
export async function detalleReposicion(usuario: UsuarioConRol, reposicionId: number): Promise<DetalleReposicion> {
  const r = await prisma.reposicionCajaMenor.findUnique({ where: { id: reposicionId }, select: SELECT_REPOSICION });
  await exigirDuenioOVerTodo(usuario, r?.titularId ?? null, "La reposición");
  const items = await prisma.itemReposicionCajaMenor.findMany({
    where: { reposicionId }, select: { valor: true, soporte: { select: SELECT_SOPORTE } }, orderBy: { soporteId: "asc" },
  });
  return { reposicion: aVistaRep(r!), items };
}

/** Detalle de una reposición de fondo: datos y pago, gastos incluidos y totales por rubro (cuenta Siesa). */
const dmy = (s: string): string => s.split("-").reverse().join("/");

export function hojasReposicion(d: DetalleReposicion): HojaExport[] {
  const r = d.reposicion;
  const gastos: (string | number)[][] = d.items.map((i) => [
    dmy(fechaIso(i.soporte.fechaGasto)), i.soporte.titular.nombre, i.soporte.rubro.nombre, i.soporte.rubro.cuentaSiesa,
    ETIQUETA_TIPO_SOPORTE[i.soporte.tipo as TipoSoporte] ?? i.soporte.tipo, i.soporte.tercero, i.soporte.terceroDoc, i.soporte.numero ?? "", i.soporte.detalle, i.valor,
  ]);
  gastos.push(["TOTAL", "", "", "", "", "", "", "", "", d.items.reduce((s, x) => s + x.valor, 0)]);
  const porRubro = new Map<string, { cuenta: string; rubro: string; n: number; valor: number }>();
  for (const i of d.items) {
    const k = `${i.soporte.rubro.cuentaSiesa}|${i.soporte.rubro.nombre}`;
    const x = porRubro.get(k) ?? { cuenta: i.soporte.rubro.cuentaSiesa, rubro: i.soporte.rubro.nombre, n: 0, valor: 0 };
    x.n += 1; x.valor += i.valor;
    porRubro.set(k, x);
  }
  const rubros: (string | number)[][] = [...porRubro.values()].sort((a, b) => a.cuenta.localeCompare(b.cuenta) || a.rubro.localeCompare(b.rubro)).map((x) => [x.cuenta, x.rubro, x.n, x.valor]);
  rubros.push(["TOTAL", "", d.items.length, d.items.reduce((s, x) => s + x.valor, 0)]);
  const fechaSolicitud = r.solicitadaEn.toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const datos: (string | number)[][] = [
    ["Consecutivo", r.consecutivo], ["Estado", ETIQUETA_ESTADO_REPOSICION[r.estado as keyof typeof ETIQUETA_ESTADO_REPOSICION] ?? r.estado],
    ["Fondo", r.fondo.nombre], ["Ciudad", r.fondo.ciudad], ["Responsable", r.fondo.titular.nombre],
    ["Total", r.total], ["Gastos", r.nSoportes], ["Solicitada", `${dmy(fechaSolicitud)} por ${r.solicitadaPor?.nombre ?? ""}`], ["Observación", r.observacion ?? ""],
  ];
  if (r.aprobadaPor) datos.push(["Aprobada por", r.aprobadaPor.nombre]);
  if (r.estado === "RECHAZADA") datos.push(["Motivo del rechazo", r.motivoRechazo ?? ""]);
  if (r.estado === "ANULADA") datos.push(["Motivo de anulación", r.motivoAnulacion ?? ""]);
  if (r.estado === "PAGADA" && r.fechaPago) {
    datos.push(["Fecha de pago", dmy(r.fechaPago)], ["Valor pagado", r.valorPagado ?? r.total], ["Origen del pago", ETIQUETA_ORIGEN_PAGO[r.origenPago as keyof typeof ETIQUETA_ORIGEN_PAGO] ?? r.origenPago],
      ["Referencia Bink", r.refPago ?? ""]);
  }
  return [
    { nombre: "Reposición", encabezado: ["Dato", "Valor"], filas: datos, anchos: [28, 44] },
    { nombre: "Gastos", encabezado: ["Fecha gasto", "Responsable", "Rubro", "Cuenta Siesa", "Tipo", "Tercero", "NIT / CC", "Número", "Detalle", "Valor"], filas: gastos, anchos: [12, 24, 24, 14, 20, 28, 14, 14, 36, 14] },
    { nombre: "Por rubro", encabezado: ["Cuenta Siesa", "Rubro", "Gastos", "Valor"], filas: rubros, anchos: [14, 30, 10, 16] },
  ];
}
