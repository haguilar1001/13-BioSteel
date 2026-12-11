// ==========================================================
// Caja menor Bink — consultas para las pantallas (solo lectura).
// - "Mi caja menor": SIEMPRE por el titular del usuario de sesión.
// - Tablero, KPIs y vista de otro colaborador: cajamenor.ver.
// - Bandeja: cajamenor.revisar (Contabilidad) o cajamenor.aprobar_tope (Gerencia).
// - Archivos: dueño, o quien ve todo / revisa.
// Nunca se cargan los bytes en listados (ArchivoCajaMenor aparte).
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { puede } from "@/lib/rbac/authorize";
import type { UsuarioConRol } from "@/lib/auth/session";
import { cargarTransferencias, exigir, leerConfig, titularDeUsuario, type ConfigCM, type TransferenciaVista } from "./acceso";
import { ErrorCajaMenor, type RolRevision } from "./reglas";
import { saldoACorte, transferenciasParaCorte } from "./reportes";
import {
  calcularKpis, esFechaValida, estadoTransferencia, fechaDb, hoyBogota, resumirColaborador,
  type EstadoSoporte, type EstadoTransferencia, type KpisCajaMenor, type ResumenColaborador,
} from "./saldos";

// ---------------- Mi caja menor ----------------

export interface MiCajaMenor {
  titular: { id: number; nombre: string; activo: boolean };
  config: ConfigCM;
  hoy: string;
  transferencias: TransferenciaVista[]; // más recientes primero
  resumen: ResumenColaborador;
}

/** Vista del colaborador: sus transferencias con saldos, estado y resumen. null si no es titular. */
export async function miCajaMenor(usuario: UsuarioConRol): Promise<MiCajaMenor | null> {
  const titular = await titularDeUsuario(usuario.id);
  if (!titular) return null;
  const config = await leerConfig();
  const hoy = hoyBogota();
  const ts = await cargarTransferencias({ titularId: titular.id }, { config, hoy });
  return {
    titular: { id: titular.id, nombre: titular.nombre, activo: titular.activo },
    config, hoy,
    transferencias: [...ts].reverse(),
    resumen: resumirColaborador(titular.id, ts),
  };
}

/** Transferencias propias con saldo por legalizar (comprometido > 0), para el formulario "Legalizar". */
export async function transferenciasParaLegalizar(usuario: UsuarioConRol, excluirSoporteId?: number): Promise<TransferenciaVista[]> {
  const titular = await titularDeUsuario(usuario.id);
  if (!titular) return [];
  const ts = await cargarTransferencias({ titularId: titular.id }, { excluirSoporteId });
  return ts.filter((t) => t.saldos.comprometido > 0);
}

export const SELECT_SOPORTE = {
  id: true, titularId: true, tipo: true, fechaGasto: true, valor: true, tercero: true, terceroDoc: true, detalle: true,
  numero: true, cufe: true, justificacion: true, sobreTope: true, estado: true, createdAt: true, updatedAt: true,
  motivoRechazo: true, rechazadoEn: true, aprobContabilidadEn: true, aprobGerenciaEn: true,
  rubro: { select: { id: true, nombre: true, cuentaSiesa: true } },
  titular: { select: { id: true, nombre: true } },
  registradoPor: { select: { nombre: true } },
  aprobContabilidadPor: { select: { nombre: true } },
  aprobGerenciaPor: { select: { nombre: true } },
  rechazadoPor: { select: { nombre: true } },
  archivo: { select: { id: true, nombreArchivo: true, mime: true, tamano: true } },
  aplicaciones: { select: { valor: true, transferencia: { select: { id: true, consecutivo: true, fecha: true } } } },
  // Fase 2: relación vigente que lo bloquea y recibo digital que lo generó.
  relacion: { select: { id: true, consecutivo: true } },
  recibo: { select: { id: true, numero: true, estado: true } },
  // Fondos fijos: fondo al que se imputó y reposición vigente que lo incluye.
  fondo: { select: { id: true, nombre: true } },
  reposicion: { select: { id: true, consecutivo: true, estado: true } },
} satisfies Prisma.SoporteCajaMenorSelect;

export type SoporteVista = Prisma.SoporteCajaMenorGetPayload<{ select: typeof SELECT_SOPORTE }>;

/** Soportes del titular de sesión (más recientes primero). */
export async function misSoportes(usuario: UsuarioConRol, filtro: { estado?: "EN_REVISION" | "APROBADO" | "RECHAZADO" } = {}): Promise<SoporteVista[]> {
  const titular = await titularDeUsuario(usuario.id);
  if (!titular) return [];
  return prisma.soporteCajaMenor.findMany({
    where: { titularId: titular.id, ...(filtro.estado ? { estado: filtro.estado } : {}) },
    select: SELECT_SOPORTE, orderBy: { createdAt: "desc" },
  });
}

/** Soportes de un titular (más recientes primero). Requiere cajamenor.ver (vista de colaborador del tablero). */
export async function soportesDeTitular(usuario: UsuarioConRol, titularId: number): Promise<SoporteVista[]> {
  await exigir(usuario, "cajamenor.ver");
  return prisma.soporteCajaMenor.findMany({ where: { titularId }, select: SELECT_SOPORTE, orderBy: { createdAt: "desc" } });
}

const SELECT_REINTEGRO = {
  id: true, titularId: true, fecha: true, valor: true, referencia: true, conciliado: true, conciliadoEn: true, createdAt: true,
  transferencia: { select: { id: true, consecutivo: true } },
  titular: { select: { id: true, nombre: true } },
  registradoPor: { select: { nombre: true } },
  comprobante: { select: { id: true, nombreArchivo: true, mime: true } },
} satisfies Prisma.ReintegroCajaMenorSelect;

export type ReintegroVista = Prisma.ReintegroCajaMenorGetPayload<{ select: typeof SELECT_REINTEGRO }>;

/** Reintegros del titular de sesión. */
export async function misReintegros(usuario: UsuarioConRol): Promise<ReintegroVista[]> {
  const titular = await titularDeUsuario(usuario.id);
  if (!titular) return [];
  return prisma.reintegroCajaMenor.findMany({ where: { titularId: titular.id }, select: SELECT_REINTEGRO, orderBy: { fecha: "desc" } });
}

/** ¿Puede ver lo de todos? (ver, gestionar, revisar o aprobar tope). */
export async function veTodo(usuario: UsuarioConRol): Promise<boolean> {
  return (await puede(usuario, "cajamenor.ver")) || (await puede(usuario, "cajamenor.gestionar")) || (await puede(usuario, "cajamenor.revisar")) || (await puede(usuario, "cajamenor.aprobar_tope"));
}

/** Lanza si el registro no es del usuario y no puede ver todo. Mismo mensaje en ambos casos (no revela existencia). */
export async function exigirDuenioOVerTodo(usuario: UsuarioConRol, titularId: number | null, que: string): Promise<void> {
  if (titularId != null) {
    const propio = await titularDeUsuario(usuario.id);
    if (propio?.id === titularId) return;
  }
  if (titularId != null && (await veTodo(usuario))) return;
  throw new ErrorCajaMenor(`${que} no existe.`);
}

export interface DetalleTransferencia {
  transferencia: TransferenciaVista & { titular: string };
  soportes: SoporteVista[]; // los que tienen aplicación en esta transferencia (incluye rechazados)
  reintegros: ReintegroVista[];
}

/** Detalle de una transferencia: del usuario, o cualquiera si puede ver todo. */
export async function detalleTransferencia(usuario: UsuarioConRol, transferenciaId: number): Promise<DetalleTransferencia> {
  const base = await prisma.transferenciaCajaMenor.findUnique({ where: { id: transferenciaId }, select: { titularId: true, titular: { select: { nombre: true } } } });
  await exigirDuenioOVerTodo(usuario, base?.titularId ?? null, "La transferencia");
  const [t] = await cargarTransferencias({ id: transferenciaId });
  const [soportes, reintegros] = await Promise.all([
    prisma.soporteCajaMenor.findMany({ where: { aplicaciones: { some: { transferenciaId } } }, select: SELECT_SOPORTE, orderBy: { createdAt: "asc" } }),
    prisma.reintegroCajaMenor.findMany({ where: { transferenciaId }, select: SELECT_REINTEGRO, orderBy: { fecha: "asc" } }),
  ]);
  return { transferencia: { ...t!, titular: base!.titular.nombre }, soportes, reintegros };
}

/** Detalle de un soporte (sin bytes): del usuario, o cualquiera si puede ver todo / revisar. */
export async function detalleSoporte(usuario: UsuarioConRol, soporteId: number): Promise<SoporteVista> {
  const s = await prisma.soporteCajaMenor.findUnique({ where: { id: soporteId }, select: SELECT_SOPORTE });
  await exigirDuenioOVerTodo(usuario, s?.titularId ?? null, "El soporte");
  return s!;
}

// ---------------- Tablero (Contabilidad y Gerencia) ----------------

export interface FiltrosTablero {
  desde?: string; // AAAA-MM-DD, fecha de la transferencia
  hasta?: string;
  titularId?: number;
  estado?: EstadoTransferencia;
}

export interface FilaTablero extends ResumenColaborador {
  nombre: string;
  esTarjetaMadre: boolean;
}

export interface Tablero {
  hoy: string;
  config: ConfigCM;
  kpis: KpisCajaMenor & { soportesEnRevision: number; soportesSobreTopeSinGerencia: number };
  filas: FilaTablero[]; // orden: mayor saldo contable primero
}

function whereFiltros(f: FiltrosTablero): Prisma.TransferenciaCajaMenorWhereInput {
  const fecha: Prisma.DateTimeFilter = {};
  if (f.desde && esFechaValida(f.desde)) fecha.gte = fechaDb(f.desde);
  if (f.hasta && esFechaValida(f.hasta)) fecha.lte = fechaDb(f.hasta);
  return {
    ...(fecha.gte || fecha.lte ? { fecha } : {}),
    ...(f.titularId ? { titularId: f.titularId } : {}),
  };
}

/**
 * Con `hasta`, recalcula los saldos de cada transferencia AL CIERRE de ese día con
 * `saldoACorte` (la misma función del arqueo): soportes aprobados con fecha del gasto
 * ≤ hasta y reintegros con fecha ≤ hasta. El estado se recalcula con esos movimientos
 * (los días de vencimiento siguen contando hasta hoy). Sin `hasta`, no cambia nada (a hoy).
 */
async function conSaldosAlCorte(ts: TransferenciaVista[], hasta: string | undefined, config: ConfigCM, hoy: string): Promise<TransferenciaVista[]> {
  if (!hasta || !esFechaValida(hasta) || ts.length === 0) return ts;
  const filas = new Map((await transferenciasParaCorte(hasta, undefined, ts.map((t) => t.id))).map((f) => [f.id, f]));
  return ts.map((t) => {
    const f = filas.get(t.id);
    if (!f) return t;
    const calc = estadoTransferencia({
      fecha: t.fecha,
      valor: t.valor,
      aplicaciones: f.aplicaciones.filter((a) => a.fechaGasto <= hasta && a.estado !== "RECHAZADO").map((a) => ({ valor: a.valor, estado: a.estado as EstadoSoporte })),
      reintegros: f.reintegros.filter((r) => r.fecha <= hasta),
    }, hoy, config.plazoDias);
    const s = saldoACorte(f, hasta);
    return { ...t, ...calc, saldos: { ...calc.saldos, aprobado: s.aprobado, reintegrado: s.reintegrado, contable: s.saldo } };
  });
}

/**
 * Tablero general. Todas las cifras salen del MISMO conjunto de transferencias
 * (las de fecha dentro del filtro, incluidos los saldos iniciales). Sin `hasta`,
 * "legalizado" y "reintegrado" son lo aplicado/abonado a esas transferencias a hoy;
 * con `hasta`, son los saldos al cierre de esa fecha (igual que el arqueo).
 * El filtro de estado usa el estado calculado.
 */
export async function tableroCajaMenor(usuario: UsuarioConRol, filtros: FiltrosTablero = {}): Promise<Tablero> {
  await exigir(usuario, "cajamenor.ver");
  const config = await leerConfig();
  const hoy = hoyBogota();
  let ts = await conSaldosAlCorte(await cargarTransferencias(whereFiltros(filtros), { config, hoy }), filtros.hasta, config, hoy);
  if (filtros.estado) ts = ts.filter((t) => t.estado === filtros.estado);

  const titulares = await prisma.titularCajaMenor.findMany({ select: { id: true, nombre: true, esTarjetaMadre: true } });
  const porTitular = new Map<number, TransferenciaVista[]>();
  for (const t of ts) {
    const l = porTitular.get(t.titularId) ?? [];
    l.push(t);
    porTitular.set(t.titularId, l);
  }
  const filas: FilaTablero[] = [];
  for (const tt of titulares) {
    const l = porTitular.get(tt.id);
    if (!l) continue;
    filas.push({ ...resumirColaborador(tt.id, l), nombre: tt.nombre, esTarjetaMadre: tt.esTarjetaMadre });
  }
  filas.sort((a, b) => b.saldoContable - a.saldoContable || a.nombre.localeCompare(b.nombre, "es"));

  // Mismo conjunto de transferencias que las demás cifras (fecha, colaborador y estado calculado).
  const enTransferencias = { aplicaciones: { some: { transferenciaId: { in: ts.map((t) => t.id) } } } };
  const [soportesEnRevision, soportesSobreTopeSinGerencia] = await Promise.all([
    prisma.soporteCajaMenor.count({ where: { estado: "EN_REVISION", ...enTransferencias } }),
    prisma.soporteCajaMenor.count({ where: { estado: "EN_REVISION", sobreTope: true, aprobGerenciaPorId: null, ...enTransferencias } }),
  ]);
  return { hoy, config, kpis: { ...calcularKpis(ts), soportesEnRevision, soportesSobreTopeSinGerencia }, filas };
}

/** Transferencias de un colaborador (clic en la fila del tablero). Requiere cajamenor.ver. */
export async function transferenciasDeColaborador(
  usuario: UsuarioConRol,
  titularId: number,
  filtros: Omit<FiltrosTablero, "titularId"> = {},
): Promise<{ titular: { id: number; nombre: string }; transferencias: TransferenciaVista[]; resumen: ResumenColaborador }> {
  await exigir(usuario, "cajamenor.ver");
  const titular = await prisma.titularCajaMenor.findUnique({ where: { id: titularId }, select: { id: true, nombre: true } });
  if (!titular) throw new ErrorCajaMenor("El titular no existe.");
  const config = await leerConfig();
  let ts = await conSaldosAlCorte(await cargarTransferencias(whereFiltros({ ...filtros, titularId }), { config }), filtros.hasta, config, hoyBogota());
  if (filtros.estado) ts = ts.filter((t) => t.estado === filtros.estado);
  return { titular, transferencias: [...ts].reverse(), resumen: resumirColaborador(titularId, ts) };
}

/** Reintegros de todos (conciliación). Requiere cajamenor.ver o cajamenor.gestionar. */
export async function listarReintegros(
  usuario: UsuarioConRol,
  f: { desde?: string; hasta?: string; titularId?: number; conciliado?: boolean } = {},
): Promise<ReintegroVista[]> {
  if (!(await puede(usuario, "cajamenor.gestionar"))) await exigir(usuario, "cajamenor.ver");
  const fecha: Prisma.DateTimeFilter = {};
  if (f.desde && esFechaValida(f.desde)) fecha.gte = fechaDb(f.desde);
  if (f.hasta && esFechaValida(f.hasta)) fecha.lte = fechaDb(f.hasta);
  return prisma.reintegroCajaMenor.findMany({
    where: {
      ...(fecha.gte || fecha.lte ? { fecha } : {}),
      ...(f.titularId ? { titularId: f.titularId } : {}),
      ...(f.conciliado != null ? { conciliado: f.conciliado } : {}),
    },
    select: SELECT_REINTEGRO, orderBy: { fecha: "desc" },
  });
}

// ---------------- Bandeja de revisión ----------------

/**
 * Soportes por revisar (más antiguos primero, sin bytes):
 * - CONTABILIDAD: todos los EN_REVISION que aún no tienen su aprobación.
 * - GERENCIA: EN_REVISION sobre el tope sin aprobación de Gerencia.
 * Excluye los del propio revisor (no puede revisarlos).
 */
export async function bandejaRevision(usuario: UsuarioConRol, como: RolRevision): Promise<SoporteVista[]> {
  await exigir(usuario, como === "GERENCIA" ? "cajamenor.aprobar_tope" : "cajamenor.revisar");
  const propio = await titularDeUsuario(usuario.id);
  return prisma.soporteCajaMenor.findMany({
    where: {
      estado: "EN_REVISION",
      ...(como === "GERENCIA" ? { sobreTope: true, aprobGerenciaPorId: null } : { aprobContabilidadPorId: null }),
      ...(propio ? { titularId: { not: propio.id } } : {}),
      // OR explícito: un NOT simple descartaría también las filas con registradoPorId NULL.
      OR: [{ registradoPorId: null }, { registradoPorId: { not: usuario.id } }],
    },
    select: SELECT_SOPORTE,
    orderBy: { createdAt: "asc" },
  });
}

// ---------------- Archivos ----------------

/** "firma": firma PNG de un recibo de caja menor (id = id del recibo). "reposicion": comprobante del pago (id = id de la reposición). */
export type TipoArchivo = "soporte" | "transferencia" | "reintegro" | "firma" | "reposicion";

/**
 * Bytes de un soporte o comprobante para servirlos en una ruta (route handler).
 * Autoriza: dueño (titular de sesión) o quien ve todo / revisa.
 * Servir con el `mime` guardado, `X-Content-Type-Options: nosniff` y
 * `Content-Disposition: inline; filename="<nombreArchivo>"`.
 */
export async function obtenerArchivo(
  usuario: UsuarioConRol,
  tipo: TipoArchivo,
  id: number,
): Promise<{ nombreArchivo: string; mime: string; contenido: Uint8Array }> {
  let titularId: number | null = null;
  let where: Prisma.ArchivoCajaMenorWhereUniqueInput;
  if (tipo === "soporte") {
    titularId = (await prisma.soporteCajaMenor.findUnique({ where: { id }, select: { titularId: true } }))?.titularId ?? null;
    where = { soporteId: id };
  } else if (tipo === "transferencia") {
    titularId = (await prisma.transferenciaCajaMenor.findUnique({ where: { id }, select: { titularId: true } }))?.titularId ?? null;
    where = { transferenciaId: id };
  } else if (tipo === "reintegro") {
    titularId = (await prisma.reintegroCajaMenor.findUnique({ where: { id }, select: { titularId: true } }))?.titularId ?? null;
    where = { reintegroId: id };
  } else if (tipo === "firma") {
    titularId = (await prisma.reciboCajaMenor.findUnique({ where: { id }, select: { soporte: { select: { titularId: true } } } }))?.soporte.titularId ?? null;
    where = { reciboFirmaId: id };
  } else {
    titularId = (await prisma.reposicionCajaMenor.findUnique({ where: { id }, select: { titularId: true } }))?.titularId ?? null;
    where = { reposicionId: id };
  }
  await exigirDuenioOVerTodo(usuario, titularId, "El archivo");
  const a = await prisma.archivoCajaMenor.findUnique({ where, select: { nombreArchivo: true, mime: true, contenido: true } });
  if (!a) throw new ErrorCajaMenor("El archivo no existe.");
  return a;
}
