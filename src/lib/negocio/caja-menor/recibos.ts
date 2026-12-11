// ==========================================================
// Caja menor Bink — recibo de caja menor digital (fase 2).
//
// - Lo crea el titular de sesión (como un soporte): consecutivo general
//   RCM-000001 (máximo + 1 bajo pg_advisory_xact_lock; los recibos no se
//   borran, así que nunca salta ni se reutiliza).
// - En la MISMA transacción crea su SoporteCajaMenor tipo RECIBO_CAJA_MENOR
//   (rubro, valor, reparto entre transferencias, tope y doble aprobación:
//   exactamente las reglas del soporte) y lo deja EN_REVISION.
// - Firma PNG obligatoria (ArchivoCajaMenor.reciboFirmaId). La foto de apoyo
//   opcional queda como el archivo del soporte (ArchivoCajaMenor.soporteId).
// - Lo firmado no se edita: para corregir, se anula y se genera otro.
// - Anular (validarAnulacionRecibo): dueño o Contabilidad, si el soporte no
//   está aprobado ni en una relación. El soporte EN_REVISION pasa a RECHAZADO
//   (devuelve el saldo); el número se conserva con estado ANULADO.
// - Fondos fijos: con `fondoId` (en vez de aplicaciones) el recibo es un gasto
//   del fondo; mismas validaciones (validarContenido) y aviso de umbral.
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { prisma } from "@/lib/db";
import { puede } from "@/lib/rbac/authorize";
import { conBloqueo, exigirTitular, leerConfig, titularDeUsuario } from "./acceso";
import { exigirImagen, validarFirmaPng, type ArchivoValidado } from "./archivos";
import { avisoSobreTope, avisoSoporteRechazado } from "./avisos-reglas";
import { datosSoporteAviso, encolarAviso } from "./avisos";
import { exigirDuenioOVerTodo, veTodo } from "./consultas";
import {
  ErrorCajaMenor, formatoRecibo, motivoSchema, parsear, reciboSchema, siguienteNumeroRecibo, validarAnulacionRecibo,
  type ReciboInput, type SoporteDatos,
} from "./reglas";
import { esFechaValida, fechaDb, fechaIso, hoyBogota, type EstadoSoporte } from "./saldos";
import { validarContenido } from "./soportes";
import { avisarUmbralSiToca } from "./fondos";
import { valorEnLetras } from "./valor-en-letras";

export interface ResultadoRecibo {
  reciboId: number;
  consecutivo: string; // RCM-000001
  soporteId: number;
  sobreTope: boolean;
  /** Avisos que no bloquean. */
  avisos: string[];
}

/**
 * El titular de sesión genera un recibo de caja menor y su soporte (EN_REVISION).
 * `firma`: bytes PNG o data URL "data:image/png;base64,…" (canvas.toDataURL()).
 * `fotoApoyo`: opcional, pasada antes por validarArchivo(); debe ser imagen.
 * Sobre el tope exige justificación y encola el aviso a Gerencia.
 */
export async function crearRecibo(
  usuario: UsuarioConRol,
  input: ReciboInput,
  firma: string | Uint8Array,
  fotoApoyo?: ArchivoValidado | null,
  ip?: string | null,
): Promise<ResultadoRecibo> {
  const d = parsear(reciboSchema, input);
  const firmaV = validarFirmaPng(firma);
  const foto = fotoApoyo ? exigirImagen(fotoApoyo) : null;
  const sd: SoporteDatos = {
    tipo: "RECIBO_CAJA_MENOR", rubroId: d.rubroId, fechaGasto: d.fecha, valor: d.valor, tercero: d.pagadoA,
    terceroDoc: d.numeroId, detalle: d.concepto, numero: undefined, cufe: undefined, justificacion: d.justificacion,
    aplicaciones: d.aplicaciones, fondoId: d.fondoId,
  };
  const r = await conBloqueo(async (tx) => {
    const titular = await exigirTitular(usuario, tx);
    const v = await validarContenido(tx, titular.id, sd, !!foto);
    const max = await tx.reciboCajaMenor.aggregate({ _max: { numero: true } });
    const numero = siguienteNumeroRecibo(max._max.numero);
    const consecutivo = formatoRecibo(numero);
    const s = await tx.soporteCajaMenor.create({
      data: {
        titularId: titular.id, tipo: "RECIBO_CAJA_MENOR", rubroId: d.rubroId, fechaGasto: fechaDb(d.fecha), valor: d.valor,
        tercero: d.pagadoA, terceroDoc: d.numeroId, detalle: d.concepto, numero: consecutivo, cufe: null, claveDuplicado: null,
        justificacion: d.justificacion ?? null, sobreTope: v.sobreTope, registradoPorId: usuario.id, fondoId: d.fondoId ?? null,
        aplicaciones: { create: d.aplicaciones.map((a) => ({ transferenciaId: a.transferenciaId, valor: a.valor })) },
      },
    });
    if (foto) await tx.archivoCajaMenor.create({ data: { soporteId: s.id, ...foto, subidoPorId: usuario.id } });
    const rec = await tx.reciboCajaMenor.create({
      data: {
        numero, soporteId: s.id, ciudad: d.ciudad, fecha: fechaDb(d.fecha), pagadoA: d.pagadoA, tipoId: d.tipoId,
        numeroId: d.numeroId, concepto: d.concepto, valor: d.valor, valorLetras: valorEnLetras(d.valor),
        firmoColaborador: d.firmoColaborador, registradoPorId: usuario.id,
      },
    });
    await tx.archivoCajaMenor.create({
      data: { reciboFirmaId: rec.id, ...firmaV, nombreArchivo: `firma-${consecutivo}.png`, subidoPorId: usuario.id },
    });
    if (v.sobreTope) await encolarAviso(tx, avisoSobreTope(await datosSoporteAviso(tx, s.id), hoyBogota()));
    if (d.fondoId != null) await avisarUmbralSiToca(tx, d.fondoId);
    return { reciboId: rec.id, consecutivo, soporteId: s.id, sobreTope: v.sobreTope, avisos: v.avisos };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.recibo.crear", entidad: "ReciboCajaMenor", entidadId: r.reciboId, ip,
    valorNuevo: {
      ...d, consecutivo: r.consecutivo, soporteId: r.soporteId, sobreTope: r.sobreTope,
      firma: { tamano: firmaV.tamano }, fotoApoyo: foto ? { nombre: foto.nombreArchivo, mime: foto.mime, tamano: foto.tamano } : null,
    },
  });
  return r;
}

/**
 * Anula un recibo con motivo (5–500). Ver reglas en validarAnulacionRecibo.
 * Si lo anula Contabilidad (no el dueño), avisa al colaborador como soporte rechazado.
 */
export async function anularRecibo(usuario: UsuarioConRol, reciboId: number, motivo: string, ip?: string | null): Promise<void> {
  const m = parsear(motivoSchema, motivo);
  const puedeRevisar = await puede(usuario, "cajamenor.revisar");
  const r = await conBloqueo(async (tx) => {
    const rec = await tx.reciboCajaMenor.findUnique({
      where: { id: reciboId },
      select: {
        id: true, numero: true, estado: true, soporteId: true,
        soporte: { select: { estado: true, relacionId: true, titular: { select: { usuarioId: true } } } },
      },
    });
    if (!rec) throw new ErrorCajaMenor("El recibo no existe.");
    const esDuenio = rec.soporte.titular.usuarioId === usuario.id;
    const estadoSoporte = rec.soporte.estado as EstadoSoporte;
    validarAnulacionRecibo({ estado: rec.estado, estadoSoporte, enRelacion: rec.soporte.relacionId != null, esDuenio, puedeRevisar });
    const consecutivo = formatoRecibo(rec.numero);
    const ahora = new Date();
    await tx.reciboCajaMenor.update({
      where: { id: reciboId },
      data: { estado: "ANULADO", anuladoPorId: usuario.id, anuladoEn: ahora, motivoAnulacion: m },
    });
    if (estadoSoporte === "EN_REVISION") {
      const motivoRechazo = `Recibo ${consecutivo} anulado: ${m}`.slice(0, 500);
      await tx.soporteCajaMenor.update({
        where: { id: rec.soporteId },
        data: { estado: "RECHAZADO", motivoRechazo, rechazadoPorId: usuario.id, rechazadoEn: ahora },
      });
      if (!esDuenio) await encolarAviso(tx, avisoSoporteRechazado(await datosSoporteAviso(tx, rec.soporteId, motivoRechazo), hoyBogota()));
    }
    return { consecutivo, soporteId: rec.soporteId, estadoSoporte, esDuenio };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.recibo.anular", entidad: "ReciboCajaMenor", entidadId: reciboId, ip,
    valorAnterior: { estado: "VIGENTE", estadoSoporte: r.estadoSoporte },
    valorNuevo: { estado: "ANULADO", consecutivo: r.consecutivo, motivo: m, soporteId: r.soporteId, comoDuenio: r.esDuenio },
  });
}

// ---------------- Consultas ----------------

const SELECT_RECIBO = {
  id: true, numero: true, estado: true, ciudad: true, fecha: true, pagadoA: true, tipoId: true, numeroId: true,
  concepto: true, valor: true, valorLetras: true, firmoColaborador: true, createdAt: true,
  anuladoEn: true, motivoAnulacion: true,
  registradoPor: { select: { nombre: true } },
  anuladoPor: { select: { nombre: true } },
  firma: { select: { id: true } },
  soporte: {
    select: {
      id: true, titularId: true, estado: true, sobreTope: true, justificacion: true, updatedAt: true,
      aprobContabilidadEn: true, aprobGerenciaEn: true, rechazadoEn: true, motivoRechazo: true,
      aprobContabilidadPor: { select: { nombre: true } },
      aprobGerenciaPor: { select: { nombre: true } },
      rechazadoPor: { select: { nombre: true } },
      titular: { select: { id: true, nombre: true } },
      rubro: { select: { id: true, nombre: true, cuentaSiesa: true } },
      archivo: { select: { id: true, nombreArchivo: true, mime: true } },
      relacion: { select: { id: true, consecutivo: true } },
      fondo: { select: { id: true, nombre: true } },
      aplicaciones: { select: { valor: true, transferencia: { select: { id: true, consecutivo: true, fecha: true } } } },
    },
  },
} satisfies Prisma.ReciboCajaMenorSelect;

type FilaRecibo = Prisma.ReciboCajaMenorGetPayload<{ select: typeof SELECT_RECIBO }>;

export interface ReciboVista extends Omit<FilaRecibo, "fecha"> {
  consecutivo: string;
  fecha: string; // AAAA-MM-DD
  /** Hay firma guardada (servir con obtenerArchivo(u, "firma", recibo.id)). */
  tieneFirma: boolean;
  /** Foto de apoyo = archivo del soporte (obtenerArchivo(u, "soporte", soporte.id)). */
  tieneFotoApoyo: boolean;
}

function aVistaRecibo(r: FilaRecibo): ReciboVista {
  return { ...r, consecutivo: formatoRecibo(r.numero), fecha: fechaIso(r.fecha), tieneFirma: r.firma != null, tieneFotoApoyo: r.soporte.archivo != null };
}

/** Detalle (sin bytes): del dueño, o de cualquiera si puede ver todo / revisar / aprobar tope. */
export async function detalleRecibo(usuario: UsuarioConRol, reciboId: number): Promise<ReciboVista> {
  const r = await prisma.reciboCajaMenor.findUnique({ where: { id: reciboId }, select: SELECT_RECIBO });
  await exigirDuenioOVerTodo(usuario, r?.soporte.titularId ?? null, "El recibo");
  return aVistaRecibo(r!);
}

export interface FiltrosRecibos {
  desde?: string; // fecha del recibo
  hasta?: string;
  /** Solo para quien ve todo; el colaborador siempre ve los suyos. */
  titularId?: number;
  estado?: "VIGENTE" | "ANULADO";
  estadoSoporte?: EstadoSoporte;
  /** Número exacto (42) o "RCM-000042". */
  numero?: number | string;
}

/** Recibos (más recientes primero). El colaborador ve solo los suyos; quien ve todo, todos. */
export async function listarRecibos(usuario: UsuarioConRol, f: FiltrosRecibos = {}): Promise<ReciboVista[]> {
  const todo = await veTodo(usuario);
  let titularId: number | undefined;
  if (!todo) {
    const t = await titularDeUsuario(usuario.id);
    if (!t) return [];
    titularId = t.id;
  } else if (f.titularId) titularId = f.titularId;
  const fecha: Prisma.DateTimeFilter = {};
  if (f.desde && esFechaValida(f.desde)) fecha.gte = fechaDb(f.desde);
  if (f.hasta && esFechaValida(f.hasta)) fecha.lte = fechaDb(f.hasta);
  const numero = typeof f.numero === "string" ? Number(f.numero.replace(/^RCM-?/i, "")) : f.numero;
  const filas = await prisma.reciboCajaMenor.findMany({
    where: {
      ...(fecha.gte || fecha.lte ? { fecha } : {}),
      ...(f.estado ? { estado: f.estado } : {}),
      ...(numero && Number.isSafeInteger(numero) ? { numero } : {}),
      ...(titularId || f.estadoSoporte ? { soporte: { ...(titularId ? { titularId } : {}), ...(f.estadoSoporte ? { estado: f.estadoSoporte } : {}) } } : {}),
    },
    select: SELECT_RECIBO,
    orderBy: { numero: "desc" },
    take: 1000,
  });
  return filas.map(aVistaRecibo);
}

export type MarcaAguaRecibo = "PENDIENTE DE APROBACIÓN" | "RECHAZADO" | "ANULADO" | null;

/** Marca de agua del PDF: anulado > rechazado > pendiente (no aprobado) > ninguna. */
export function marcaAguaRecibo(estado: "VIGENTE" | "ANULADO", estadoSoporte: EstadoSoporte): MarcaAguaRecibo {
  if (estado === "ANULADO") return "ANULADO";
  if (estadoSoporte === "RECHAZADO") return "RECHAZADO";
  if (estadoSoporte !== "APROBADO") return "PENDIENTE DE APROBACIÓN";
  return null;
}

export interface PersonaFecha { nombre: string; en: Date }

export interface DatosPdfRecibo {
  encabezado: { titulo: string; formatoCodigo: string; formatoVersion: string; formatoFecha: string | null };
  reciboId: number;
  consecutivo: string;
  estado: "VIGENTE" | "ANULADO";
  estadoSoporte: EstadoSoporte;
  marcaAgua: MarcaAguaRecibo;
  ciudad: string;
  fecha: string;
  pagadoA: string;
  tipoId: "CC" | "NIT";
  numeroId: string;
  concepto: string;
  rubro: { nombre: string; cuentaSiesa: string };
  valor: number;
  valorLetras: string;
  titular: string;
  transferencias: { consecutivo: string; fecha: string; valorAplicado: number }[];
  /** Fondo fijo al que se imputó (en vez de transferencias). */
  fondo: string | null;
  firma: { mime: string; contenido: Uint8Array } | null;
  firmoColaborador: boolean;
  /** Puede ser JPG, PNG o WEBP: si la librería de PDF no admite WEBP, convertir o omitir. */
  fotoApoyo: { mime: string; contenido: Uint8Array } | null;
  registro: PersonaFecha;
  sobreTope: boolean;
  justificacion: string | null;
  aprobaciones: { contabilidad: PersonaFecha | null; gerencia: PersonaFecha | null; requiereGerencia: boolean };
  rechazo: (PersonaFecha & { motivo: string }) | null;
  anulacion: (PersonaFecha & { motivo: string }) | null;
  relacion: string | null; // RL-2026-001 si está relacionado
}

/** Todo lo que necesita el PDF del recibo (incluye bytes de firma y foto). Mismo acceso que detalleRecibo. */
export async function datosPdfRecibo(usuario: UsuarioConRol, reciboId: number): Promise<DatosPdfRecibo> {
  const r = await detalleRecibo(usuario, reciboId);
  const [config, firma, foto] = await Promise.all([
    leerConfig(),
    prisma.archivoCajaMenor.findUnique({ where: { reciboFirmaId: reciboId }, select: { mime: true, contenido: true } }),
    r.tieneFotoApoyo ? prisma.archivoCajaMenor.findUnique({ where: { soporteId: r.soporte.id }, select: { mime: true, contenido: true } }) : null,
  ]);
  const s = r.soporte;
  const pf = (p: { nombre: string } | null, en: Date | null): PersonaFecha | null => (p && en ? { nombre: p.nombre, en } : null);
  const estadoSoporte = s.estado as EstadoSoporte;
  return {
    encabezado: { titulo: "Recibo de caja menor", formatoCodigo: config.formatoCodigo, formatoVersion: config.formatoVersion, formatoFecha: config.formatoFecha },
    reciboId: r.id, consecutivo: r.consecutivo, estado: r.estado, estadoSoporte, marcaAgua: marcaAguaRecibo(r.estado, estadoSoporte),
    ciudad: r.ciudad, fecha: r.fecha, pagadoA: r.pagadoA, tipoId: r.tipoId, numeroId: r.numeroId, concepto: r.concepto,
    rubro: { nombre: s.rubro.nombre, cuentaSiesa: s.rubro.cuentaSiesa }, valor: r.valor, valorLetras: r.valorLetras,
    titular: s.titular.nombre,
    transferencias: s.aplicaciones.map((a) => ({ consecutivo: a.transferencia.consecutivo, fecha: fechaIso(a.transferencia.fecha), valorAplicado: a.valor })),
    fondo: s.fondo?.nombre ?? null,
    firma, firmoColaborador: r.firmoColaborador, fotoApoyo: foto,
    registro: { nombre: r.registradoPor?.nombre ?? "(usuario eliminado)", en: r.createdAt },
    sobreTope: s.sobreTope, justificacion: s.justificacion,
    aprobaciones: {
      contabilidad: pf(s.aprobContabilidadPor, s.aprobContabilidadEn),
      gerencia: pf(s.aprobGerenciaPor, s.aprobGerenciaEn),
      requiereGerencia: s.sobreTope,
    },
    rechazo: s.estado === "RECHAZADO" && s.rechazadoEn ? { nombre: s.rechazadoPor?.nombre ?? "", en: s.rechazadoEn, motivo: s.motivoRechazo ?? "" } : null,
    anulacion: r.estado === "ANULADO" && r.anuladoEn ? { nombre: r.anuladoPor?.nombre ?? "", en: r.anuladoEn, motivo: r.motivoAnulacion ?? "" } : null,
    relacion: s.relacion?.consecutivo ?? null,
  };
}
