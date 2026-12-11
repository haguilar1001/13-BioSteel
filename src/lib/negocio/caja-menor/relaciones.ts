// ==========================================================
// Caja menor Bink — relación de legalización RL-AAAA-NNN (fase 2).
//
// - Contabilidad (cajamenor.revisar) agrupa soportes APROBADOS, sin otra
//   relación vigente y con fecha del gasto dentro del periodo, en un corte con
//   consecutivo por año de creación (Bogotá), periodo y total.
// - Un soporte en relación VIGENTE no se edita, elimina ni reversa
//   (SoporteCajaMenor.relacionId; ver soportes.ts y recibos.ts).
// - Anular la relación (con motivo) es la única salida: conserva su número y
//   su foto (ItemRelacionCajaMenor) y libera los soportes para otra relación
//   o para reversarlos. Así un error de Contabilidad se corrige sin tocar la
//   base, y lo ya enviado a Siesa queda trazable.
// - Ver / descargar: cajamenor.revisar o cajamenor.ver (Contabilidad y Gerencia).
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { prisma } from "@/lib/db";
import { puede } from "@/lib/rbac/authorize";
import { conBloqueo, exigir, leerConfig } from "./acceso";
import {
  ErrorCajaMenor, ETIQUETA_TIPO_SOPORTE, formatoRecibo, formatoRelacion, motivoSchema, parsear, relacionSchema,
  validarSoportesRelacion, validarTamanoPdfRelacion, type RelacionInput, type TipoSoporte,
} from "./reglas";
import { esFechaValida, fechaDb, fechaIso, hoyBogota, type EstadoSoporte } from "./saldos";

async function exigirVerRelaciones(usuario: UsuarioConRol): Promise<void> {
  if (await puede(usuario, "cajamenor.revisar")) return;
  await exigir(usuario, "cajamenor.ver");
}

const SELECT_SOPORTE_REL = {
  id: true, tipo: true, fechaGasto: true, valor: true, tercero: true, terceroDoc: true, numero: true, cufe: true,
  detalle: true, estado: true, sobreTope: true, aprobContabilidadEn: true, aprobGerenciaEn: true,
  titular: { select: { id: true, nombre: true } },
  rubro: { select: { id: true, nombre: true, cuentaSiesa: true } },
  aprobContabilidadPor: { select: { nombre: true } },
  aprobGerenciaPor: { select: { nombre: true } },
  archivo: { select: { id: true, nombreArchivo: true, mime: true } },
  recibo: { select: { id: true, numero: true, estado: true } },
} satisfies Prisma.SoporteCajaMenorSelect;

type FilaSoporteRel = Prisma.SoporteCajaMenorGetPayload<{ select: typeof SELECT_SOPORTE_REL }>;

export interface SoporteRelacionVista {
  soporteId: number;
  tipo: TipoSoporte;
  tipoEtiqueta: string;
  fechaGasto: string;
  valor: number;
  titular: { id: number; nombre: string };
  tercero: string;
  terceroDoc: string;
  numero: string | null;
  cufe: string | null;
  detalle: string;
  rubro: { id: number; nombre: string; cuentaSiesa: string };
  estado: EstadoSoporte;
  sobreTope: boolean;
  aprobContabilidad: { nombre: string; en: Date } | null;
  aprobGerencia: { nombre: string; en: Date } | null;
  /** Foto/PDF del soporte: obtenerArchivo(u, "soporte", soporteId). En un recibo es la foto de apoyo. */
  archivo: { id: number; nombreArchivo: string; mime: string } | null;
  /** Recibo digital: su PDF sale de datosPdfRecibo(u, recibo.id). */
  recibo: { id: number; consecutivo: string; estado: "VIGENTE" | "ANULADO" } | null;
}

function aVistaSoporte(s: FilaSoporteRel, valor = s.valor): SoporteRelacionVista {
  const tipo = s.tipo as TipoSoporte;
  return {
    soporteId: s.id, tipo, tipoEtiqueta: ETIQUETA_TIPO_SOPORTE[tipo], fechaGasto: fechaIso(s.fechaGasto), valor,
    titular: s.titular, tercero: s.tercero, terceroDoc: s.terceroDoc, numero: s.numero, cufe: s.cufe, detalle: s.detalle,
    rubro: s.rubro, estado: s.estado as EstadoSoporte, sobreTope: s.sobreTope,
    aprobContabilidad: s.aprobContabilidadPor && s.aprobContabilidadEn ? { nombre: s.aprobContabilidadPor.nombre, en: s.aprobContabilidadEn } : null,
    aprobGerencia: s.aprobGerenciaPor && s.aprobGerenciaEn ? { nombre: s.aprobGerenciaPor.nombre, en: s.aprobGerenciaEn } : null,
    archivo: s.archivo,
    recibo: s.recibo ? { id: s.recibo.id, consecutivo: formatoRecibo(s.recibo.numero), estado: s.recibo.estado } : null,
  };
}

export interface FiltrosSoportesRelacion {
  desde: string; // fecha del gasto
  hasta: string;
  titularId?: number;
  rubroId?: number;
}

/** Soportes que pueden entrar en una relación: APROBADOS, sin relación vigente, fecha del gasto en el periodo. Requiere cajamenor.revisar. */
export async function soportesParaRelacion(usuario: UsuarioConRol, f: FiltrosSoportesRelacion): Promise<SoporteRelacionVista[]> {
  await exigir(usuario, "cajamenor.revisar");
  if (!esFechaValida(f.desde) || !esFechaValida(f.hasta) || f.desde > f.hasta) throw new ErrorCajaMenor("Periodo inválido.");
  const filas = await prisma.soporteCajaMenor.findMany({
    where: {
      estado: "APROBADO", relacionId: null,
      fechaGasto: { gte: fechaDb(f.desde), lte: fechaDb(f.hasta) },
      ...(f.titularId ? { titularId: f.titularId } : {}),
      ...(f.rubroId ? { rubroId: f.rubroId } : {}),
    },
    select: SELECT_SOPORTE_REL,
    orderBy: [{ fechaGasto: "asc" }, { id: "asc" }],
  });
  return filas.map((s) => aVistaSoporte(s));
}

export interface ResultadoRelacion {
  relacionId: number;
  consecutivo: string;
  total: number;
  nSoportes: number;
}

/** Crea la relación con los soportes elegidos (todos o ninguno). Requiere cajamenor.revisar. */
export async function crearRelacion(usuario: UsuarioConRol, input: RelacionInput, ip?: string | null): Promise<ResultadoRelacion> {
  await exigir(usuario, "cajamenor.revisar");
  const d = parsear(relacionSchema, input);
  const r = await conBloqueo(async (tx) => {
    const encontrados = await tx.soporteCajaMenor.findMany({
      where: { id: { in: d.soporteIds } },
      select: { id: true, estado: true, relacionId: true, fechaGasto: true, valor: true },
    });
    const { total } = validarSoportesRelacion(
      d.soporteIds,
      encontrados.map((s) => ({ id: s.id, estado: s.estado as EstadoSoporte, relacionId: s.relacionId, fechaGasto: fechaIso(s.fechaGasto), valor: s.valor })),
      d.desde, d.hasta,
    );
    const anio = Number(hoyBogota().slice(0, 4));
    const max = await tx.relacionCajaMenor.aggregate({ where: { anio }, _max: { numero: true } });
    const numero = (max._max.numero ?? 0) + 1;
    const consecutivo = formatoRelacion(anio, numero);
    const rel = await tx.relacionCajaMenor.create({
      data: {
        consecutivo, anio, numero, desde: fechaDb(d.desde), hasta: fechaDb(d.hasta), total, nSoportes: d.soporteIds.length,
        observacion: d.observacion ?? null, creadaPorId: usuario.id,
        items: { create: encontrados.map((s) => ({ soporteId: s.id, valor: s.valor })) },
      },
    });
    const upd = await tx.soporteCajaMenor.updateMany({
      where: { id: { in: d.soporteIds }, estado: "APROBADO", relacionId: null },
      data: { relacionId: rel.id },
    });
    if (upd.count !== d.soporteIds.length) throw new ErrorCajaMenor("Algún soporte cambió mientras se creaba la relación; recargue la página.");
    return { relacionId: rel.id, consecutivo, total, nSoportes: d.soporteIds.length };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.relacion.crear", entidad: "RelacionCajaMenor", entidadId: r.relacionId, ip,
    valorNuevo: { ...r, desde: d.desde, hasta: d.hasta, soporteIds: d.soporteIds, observacion: d.observacion ?? null },
  });
  return r;
}

/**
 * Anula una relación VIGENTE (motivo 5–500): conserva número e ítems y libera
 * sus soportes (vuelven a poder relacionarse o reversarse). Requiere cajamenor.revisar.
 */
export async function anularRelacion(usuario: UsuarioConRol, relacionId: number, motivo: string, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.revisar");
  const m = parsear(motivoSchema, motivo);
  const r = await conBloqueo(async (tx) => {
    const rel = await tx.relacionCajaMenor.findUnique({ where: { id: relacionId }, select: { consecutivo: true, estado: true, total: true } });
    if (!rel) throw new ErrorCajaMenor("La relación no existe.");
    if (rel.estado === "ANULADA") throw new ErrorCajaMenor("La relación ya está anulada.");
    await tx.relacionCajaMenor.update({
      where: { id: relacionId },
      data: { estado: "ANULADA", anuladaPorId: usuario.id, anuladaEn: new Date(), motivoAnulacion: m },
    });
    const lib = await tx.soporteCajaMenor.updateMany({ where: { relacionId }, data: { relacionId: null } });
    return { consecutivo: rel.consecutivo, total: rel.total, liberados: lib.count };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.relacion.anular", entidad: "RelacionCajaMenor", entidadId: relacionId, ip,
    valorAnterior: { estado: "VIGENTE" }, valorNuevo: { estado: "ANULADA", motivo: m, ...r },
  });
}

const SELECT_RELACION = {
  id: true, consecutivo: true, anio: true, numero: true, desde: true, hasta: true, total: true, nSoportes: true,
  estado: true, observacion: true, createdAt: true, anuladaEn: true, motivoAnulacion: true,
  creadaPor: { select: { nombre: true } },
  anuladaPor: { select: { nombre: true } },
} satisfies Prisma.RelacionCajaMenorSelect;

type FilaRelacion = Prisma.RelacionCajaMenorGetPayload<{ select: typeof SELECT_RELACION }>;

export interface RelacionVista extends Omit<FilaRelacion, "desde" | "hasta"> {
  desde: string;
  hasta: string;
}

const aVistaRelacion = (r: FilaRelacion): RelacionVista => ({ ...r, desde: fechaIso(r.desde), hasta: fechaIso(r.hasta) });

/** Relaciones (más recientes primero). Requiere cajamenor.revisar o cajamenor.ver. */
export async function listarRelaciones(
  usuario: UsuarioConRol,
  f: { anio?: number; estado?: "VIGENTE" | "ANULADA" } = {},
): Promise<RelacionVista[]> {
  await exigirVerRelaciones(usuario);
  const filas = await prisma.relacionCajaMenor.findMany({
    where: { ...(f.anio ? { anio: f.anio } : {}), ...(f.estado ? { estado: f.estado } : {}) },
    select: SELECT_RELACION,
    orderBy: [{ anio: "desc" }, { numero: "desc" }],
  });
  return filas.map(aVistaRelacion);
}

export interface TotalRubroRelacion {
  rubro: string;
  cuentaSiesa: string;
  valor: number;
  nSoportes: number;
}

export interface DetalleRelacion {
  relacion: RelacionVista;
  /** Los soportes TAL COMO se relacionaron (ítems), aunque la relación esté anulada. */
  soportes: SoporteRelacionVista[];
  porRubro: TotalRubroRelacion[];
}

/** Detalle de una relación con sus soportes y totales por rubro (cuenta Siesa). Requiere cajamenor.revisar o cajamenor.ver. */
export async function detalleRelacion(usuario: UsuarioConRol, relacionId: number): Promise<DetalleRelacion> {
  await exigirVerRelaciones(usuario);
  const rel = await prisma.relacionCajaMenor.findUnique({ where: { id: relacionId }, select: SELECT_RELACION });
  if (!rel) throw new ErrorCajaMenor("La relación no existe.");
  const items = await prisma.itemRelacionCajaMenor.findMany({
    where: { relacionId },
    select: { valor: true, soporte: { select: SELECT_SOPORTE_REL } },
    orderBy: [{ soporte: { fechaGasto: "asc" } }, { soporteId: "asc" }],
  });
  const soportes = items.map((i) => aVistaSoporte(i.soporte, i.valor));
  const m = new Map<string, TotalRubroRelacion>();
  for (const s of soportes) {
    const k = `${s.rubro.cuentaSiesa}|${s.rubro.nombre}`;
    const t = m.get(k) ?? { rubro: s.rubro.nombre, cuentaSiesa: s.rubro.cuentaSiesa, valor: 0, nSoportes: 0 };
    t.valor += s.valor;
    t.nSoportes++;
    m.set(k, t);
  }
  const porRubro = [...m.values()].sort((a, b) => a.cuentaSiesa.localeCompare(b.cuentaSiesa) || a.rubro.localeCompare(b.rubro, "es"));
  return { relacion: aVistaRelacion(rel), soportes, porRubro };
}

export interface DatosPdfRelacion extends DetalleRelacion {
  encabezado: { titulo: string; formatoCodigo: string; formatoVersion: string; formatoFecha: string | null };
  marcaAgua: "ANULADA" | null;
  /**
   * Adjuntos en el orden de los soportes: archivo (foto/PDF; servir con
   * obtenerArchivo) y/o recibo digital (PDF con datosPdfRecibo).
   */
  adjuntos: { soporteId: number; archivoId: number | null; mime: string | null; reciboId: number | null }[];
}

/** Lo que necesita el PDF de la relación (sin bytes: los adjuntos se piden por id). */
export async function datosPdfRelacion(usuario: UsuarioConRol, relacionId: number): Promise<DatosPdfRelacion> {
  const det = await detalleRelacion(usuario, relacionId);
  // Antes de cargar un solo adjunto: la suma de bytes (columna tamano) no puede pasar el límite.
  const archivoIds = det.soportes.flatMap((s) => (s.archivo ? [s.archivo.id] : []));
  const suma = archivoIds.length > 0 ? await prisma.archivoCajaMenor.aggregate({ where: { id: { in: archivoIds } }, _sum: { tamano: true } }) : null;
  validarTamanoPdfRelacion(suma?._sum.tamano ?? 0);
  const config = await leerConfig();
  return {
    ...det,
    encabezado: { titulo: "Relación de legalización de caja menor", formatoCodigo: config.formatoCodigo, formatoVersion: config.formatoVersion, formatoFecha: config.formatoFecha },
    marcaAgua: det.relacion.estado === "ANULADA" ? "ANULADA" : null,
    adjuntos: det.soportes.map((s) => ({ soporteId: s.soporteId, archivoId: s.archivo?.id ?? null, mime: s.archivo?.mime ?? null, reciboId: s.recibo?.id ?? null })),
  };
}
