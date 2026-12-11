// ==========================================================
// Caja menor Bink — acceso, transacciones y lectura de saldos (servidor).
//
// Reglas de acceso:
// - "Mi caja menor": cualquier usuario VINCULADO a un TitularCajaMenor
//   (TitularCajaMenor.usuarioId = usuario de sesión), sin importar su rol.
//   El titular SIEMPRE sale de la sesión, nunca de parámetros de la URL.
// - Ver todo / gestionar / revisar / aprobar tope / configurar: permisos
//   cajamenor.* del rol (deny-by-default).
// ==========================================================
import "server-only";
import type { Prisma, TitularCajaMenor } from "@prisma/client";
import { prisma } from "@/lib/db";
import { puede } from "@/lib/rbac/authorize";
import type { UsuarioConRol } from "@/lib/auth/session";
import type { PermisoClave } from "@/lib/rbac/permissions";
import { ErrorCajaMenor } from "./reglas";
import { estadoTransferencia, fechaIso, hoyBogota, type EstadoSoporte, type TransferenciaCalculada } from "./saldos";

export type Tx = Prisma.TransactionClient;

/** Clave del lock consultivo de Postgres del módulo (serializa escrituras que mueven saldos). */
const CLAVE_BLOQUEO = 13_020_001;

/**
 * Corre `fn` en una transacción que primero toma pg_advisory_xact_lock.
 * Así dos escrituras simultáneas no pueden dejar un saldo negativo ni
 * repetir un consecutivo. El lock se suelta solo al terminar la transacción.
 */
export async function conBloqueo<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLAVE_BLOQUEO})`;
    return fn(tx);
  }, { timeout: 20_000 });
}

/** Titular vinculado al usuario (activo o no: un inactivo aún legaliza lo pendiente). */
export async function titularDeUsuario(usuarioId: number, db: Tx | typeof prisma = prisma): Promise<TitularCajaMenor | null> {
  return db.titularCajaMenor.findUnique({ where: { usuarioId } });
}

/** Lanza si el usuario no es titular. Devuelve su titular. */
export async function exigirTitular(usuario: UsuarioConRol, db: Tx | typeof prisma = prisma): Promise<TitularCajaMenor> {
  const t = await titularDeUsuario(usuario.id, db);
  if (!t) throw new ErrorCajaMenor("Su usuario no está vinculado a una tarjeta Bink de caja menor.");
  return t;
}

/** Lanza ErrorCajaMenor si falta el permiso. */
export async function exigir(usuario: UsuarioConRol, permiso: PermisoClave): Promise<void> {
  if (!(await puede(usuario, permiso))) throw new ErrorCajaMenor("No tiene permiso para esta acción de caja menor.");
}

export interface AccesoCajaMenor {
  titular: { id: number; nombre: string; activo: boolean } | null;
  propia: boolean; // tiene "Mi caja menor" (titular vinculado)
  ver: boolean;
  gestionar: boolean;
  revisar: boolean;
  aprobarTope: boolean;
  configurar: boolean;
  /** ¿Puede entrar a /caja-menor con algo que ver? */
  alguno: boolean;
}

/** Qué puede hacer el usuario en el módulo (para menú, aterrizaje y pantallas). */
export async function accesoCajaMenor(usuario: UsuarioConRol): Promise<AccesoCajaMenor> {
  const [t, ver, gestionar, revisar, aprobarTope, configurar] = await Promise.all([
    titularDeUsuario(usuario.id),
    puede(usuario, "cajamenor.ver"),
    puede(usuario, "cajamenor.gestionar"),
    puede(usuario, "cajamenor.revisar"),
    puede(usuario, "cajamenor.aprobar_tope"),
    puede(usuario, "cajamenor.configurar"),
  ]);
  const propia = t != null;
  return {
    titular: t ? { id: t.id, nombre: t.nombre, activo: t.activo } : null,
    propia, ver, gestionar, revisar, aprobarTope, configurar,
    alguno: propia || ver || gestionar || revisar || aprobarTope || configurar,
  };
}

// ---------------- Configuración ----------------

export interface ConfigCM {
  plazoDias: number;
  topeSoporte: number;
  formatoCodigo: string;
  formatoVersion: string;
  formatoFecha: string | null;
}

export const CONFIG_INICIAL = { plazoDias: 5, topeSoporte: 150_000, formatoCodigo: "", formatoVersion: "1" } as const;

/** Lee la fila única de configuración; si no existe, usa los valores iniciales (sin escribir). */
export async function leerConfig(db: Tx | typeof prisma = prisma): Promise<ConfigCM> {
  const c = await db.configCajaMenor.findUnique({ where: { id: 1 } });
  if (!c) return { ...CONFIG_INICIAL, formatoFecha: null };
  return {
    plazoDias: c.plazoDias,
    topeSoporte: c.topeSoporte,
    formatoCodigo: c.formatoCodigo,
    formatoVersion: c.formatoVersion,
    formatoFecha: c.formatoFecha ? fechaIso(c.formatoFecha) : null,
  };
}

// ---------------- Lectura de transferencias con saldos ----------------

/** Select mínimo para calcular saldos (sin bytes). */
export const SELECT_MOVIMIENTOS = {
  id: true,
  consecutivo: true,
  titularId: true,
  fecha: true,
  valor: true,
  refBink: true,
  concepto: true,
  origen: true,
  createdAt: true,
  comprobante: { select: { id: true } },
  aplicaciones: { select: { valor: true, soporteId: true, soporte: { select: { estado: true } } } },
  reintegros: { select: { valor: true } },
} satisfies Prisma.TransferenciaCajaMenorSelect;

type FilaMovimientos = Prisma.TransferenciaCajaMenorGetPayload<{ select: typeof SELECT_MOVIMIENTOS }>;

export interface TransferenciaVista extends TransferenciaCalculada {
  valor: number;
  refBink: string | null;
  concepto: string;
  origen: "MANUAL" | "EXTRACTO" | "SALDO_INICIAL";
  tieneComprobante: boolean;
  registradaEn: Date;
}

/**
 * Calcula saldos y estado. `excluirSoporteId` ignora las aplicaciones de ese
 * soporte (para validar la edición de un soporte contra su propio saldo).
 */
export function aVista(f: FilaMovimientos, hoy: string, plazoDias: number, excluirSoporteId?: number): TransferenciaVista {
  const fecha = fechaIso(f.fecha);
  const calc = estadoTransferencia({
    fecha,
    valor: f.valor,
    aplicaciones: f.aplicaciones
      .filter((a) => a.soporteId !== excluirSoporteId)
      .map((a) => ({ valor: a.valor, estado: a.soporte.estado as EstadoSoporte })),
    reintegros: f.reintegros,
  }, hoy, plazoDias);
  return {
    ...calc,
    id: f.id,
    consecutivo: f.consecutivo,
    titularId: f.titularId,
    fecha,
    valor: f.valor,
    refBink: f.refBink,
    concepto: f.concepto,
    origen: f.origen,
    tieneComprobante: f.comprobante != null,
    registradaEn: f.createdAt,
  };
}

/** Transferencias con saldos y estado calculados, ordenadas por fecha. */
export async function cargarTransferencias(
  where: Prisma.TransferenciaCajaMenorWhereInput,
  opts: { db?: Tx | typeof prisma; hoy?: string; config?: ConfigCM; excluirSoporteId?: number } = {},
): Promise<TransferenciaVista[]> {
  const db = opts.db ?? prisma;
  const config = opts.config ?? (await leerConfig(db));
  const hoy = opts.hoy ?? hoyBogota();
  const filas = await db.transferenciaCajaMenor.findMany({ where, select: SELECT_MOVIMIENTOS, orderBy: [{ fecha: "asc" }, { id: "asc" }] });
  return filas.map((f) => aVista(f, hoy, config.plazoDias, opts.excluirSoporteId));
}
