// ==========================================================
// Caja menor Bink — fondos fijos (fase 2): catálogo, saldos, arqueos y aviso
// de umbral. Reglas puras y definiciones en fondos-reglas.ts.
//
// Acceso:
// - La responsable (usuario vinculado al titular del fondo) ve SOLO sus fondos.
// - Ver todos: cajamenor.ver / gestionar / revisar / aprobar_tope (veTodo).
// - Crear y editar fondos: cajamenor.configurar.
// - Los gastos se registran con crearSoporte / crearRecibo pasando `fondoId`
//   (soportes.ts y recibos.ts validan el fondo y el cupo aquí).
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { prisma } from "@/lib/db";
import { puede } from "@/lib/rbac/authorize";
import { conBloqueo, exigir, titularDeUsuario, type Tx } from "./acceso";
import { avisoFondoUmbral, type DatosFondoAviso } from "./avisos-reglas";
import { encolarAviso } from "./avisos";
import { SELECT_SOPORTE, exigirDuenioOVerTodo, veTodo, type SoporteVista } from "./consultas";
import {
  arqueoSchema, calcularArqueoFondo, calcularArqueoPrincipal, calcularSaldoFondo, fondoSchema, saldoFondoPrincipal,
  type ArqueoFondo, type ArqueoInput, type ArqueoPrincipal, type EstadoReposicion, type FondoInput, type GastoParaArqueo, type SaldoFondo,
} from "./fondos-reglas";
import { ErrorCajaMenor, parsear } from "./reglas";
import { transferenciasParaCorte } from "./reportes";
import { fechaDb, fechaIso, hoyBogota, type EstadoSoporte } from "./saldos";

type Db = Tx | typeof prisma;

const SELECT_FONDO = {
  id: true, nombre: true, ciudad: true, monto: true, umbralPct: true, esPrincipal: true, activo: true, createdAt: true, titularId: true,
  titular: { select: { id: true, nombre: true, usuarioId: true, esTarjetaMadre: true } },
} satisfies Prisma.FondoCajaMenorSelect;
type FilaFondo = Prisma.FondoCajaMenorGetPayload<{ select: typeof SELECT_FONDO }>;

export interface FondoVista {
  id: number;
  nombre: string;
  ciudad: string;
  titular: { id: number; nombre: string };
  monto: number;
  umbralPct: number;
  esPrincipal: boolean;
  activo: boolean;
  saldo: SaldoFondo;
  /** Reposiciones pagadas (= ciclos cerrados) y fecha en que empezó el ciclo actual. */
  ciclo: number;
  inicioCiclo: string;
  /** Reposiciones abiertas (solicitadas o aprobadas). */
  reposicionesAbiertas: number;
}

// ---------------- Lectura de gastos ----------------

const SELECT_GASTO = {
  valor: true, estado: true, fechaGasto: true,
  reposicion: { select: { estado: true, fechaPago: true } },
} satisfies Prisma.SoporteCajaMenorSelect;
type FilaGasto = Prisma.SoporteCajaMenorGetPayload<{ select: typeof SELECT_GASTO }>;

const aGasto = (g: FilaGasto, valor = g.valor): GastoParaArqueo => ({
  valor, estado: g.estado as EstadoSoporte, fechaGasto: fechaIso(g.fechaGasto),
  reposicion: g.reposicion ? { estado: g.reposicion.estado as EstadoReposicion, fechaPago: g.reposicion.fechaPago ? fechaIso(g.reposicion.fechaPago) : null } : null,
});

/** Soportes no rechazados del fondo (gastos directos). */
async function gastosDelFondo(db: Db, fondoId: number, excluirSoporteId?: number): Promise<GastoParaArqueo[]> {
  const filas = await db.soporteCajaMenor.findMany({
    where: { fondoId, estado: { not: "RECHAZADO" }, ...(excluirSoporteId ? { id: { not: excluirSoporteId } } : {}) },
    select: SELECT_GASTO,
  });
  return filas.map((g) => aGasto(g));
}

/**
 * Legalizaciones de anticipos (soportes APROBADOS sin fondo) con el valor
 * aplicado a transferencias de fecha ≤ corte, para el arqueo del principal.
 */
async function legalizacionesDeAnticipos(db: Db, corte: string): Promise<GastoParaArqueo[]> {
  const aps = await db.aplicacionSoporteCajaMenor.findMany({
    where: { transferencia: { fecha: { lte: fechaDb(corte) } }, soporte: { estado: "APROBADO", fondoId: null } },
    select: { soporteId: true, valor: true, soporte: { select: SELECT_GASTO } },
  });
  const porSoporte = new Map<number, GastoParaArqueo>();
  for (const a of aps) {
    const g = porSoporte.get(a.soporteId);
    if (g) g.valor += a.valor;
    else porSoporte.set(a.soporteId, aGasto(a.soporte, a.valor));
  }
  return [...porSoporte.values()];
}

async function arqueoPrincipalCalculado(db: Db, fondo: { id: number; monto: number }, corte: string, saldoTarjeta: number, excluirSoporteId?: number): Promise<ArqueoPrincipal> {
  const [anticipos, legalizaciones, directos] = await Promise.all([
    transferenciasParaCorte(corte, undefined, undefined, db),
    legalizacionesDeAnticipos(db, corte),
    gastosDelFondo(db, fondo.id, excluirSoporteId),
  ]);
  return calcularArqueoPrincipal({ corte, monto: fondo.monto, saldoTarjeta, anticipos, legalizaciones, directos });
}

/** Saldo y semáforo de un fondo a hoy. `excluirSoporteId` lo ignora (validar la edición de un gasto). */
export async function saldoDeFondo(
  db: Db, fondo: { id: number; monto: number; umbralPct: number; esPrincipal: boolean }, excluirSoporteId?: number,
): Promise<SaldoFondo> {
  if (fondo.esPrincipal) {
    const a = await arqueoPrincipalCalculado(db, fondo, hoyBogota(), 0, excluirSoporteId);
    return saldoFondoPrincipal(fondo.monto, fondo.umbralPct, a);
  }
  const gastos = await gastosDelFondo(db, fondo.id, excluirSoporteId);
  return calcularSaldoFondo(fondo.monto, fondo.umbralPct, gastos.map((g) => ({ valor: g.valor, estado: g.estado, reposicion: g.reposicion })));
}

async function cicloDeFondo(db: Db, fondo: { id: number; createdAt: Date }): Promise<{ ciclo: number; inicioCiclo: string; abiertas: number }> {
  const [pagadas, ultima, abiertas] = await Promise.all([
    db.reposicionCajaMenor.count({ where: { fondoId: fondo.id, estado: "PAGADA" } }),
    db.reposicionCajaMenor.findFirst({ where: { fondoId: fondo.id, estado: "PAGADA" }, orderBy: [{ fechaPago: "desc" }, { id: "desc" }], select: { fechaPago: true } }),
    db.reposicionCajaMenor.count({ where: { fondoId: fondo.id, estado: { in: ["SOLICITADA", "APROBADA"] } } }),
  ]);
  return { ciclo: pagadas, inicioCiclo: ultima?.fechaPago ? fechaIso(ultima.fechaPago) : hoyBogota(fondo.createdAt), abiertas };
}

async function aVistaFondo(db: Db, f: FilaFondo): Promise<FondoVista> {
  const [saldo, c] = await Promise.all([saldoDeFondo(db, f), cicloDeFondo(db, f)]);
  return {
    id: f.id, nombre: f.nombre, ciudad: f.ciudad, titular: { id: f.titular.id, nombre: f.titular.nombre }, monto: f.monto, umbralPct: f.umbralPct,
    esPrincipal: f.esPrincipal, activo: f.activo, saldo, ciclo: c.ciclo, inicioCiclo: c.inicioCiclo, reposicionesAbiertas: c.abiertas,
  };
}

// ---------------- Consultas ----------------

/** Fondos con saldo. Quien ve todo: todos; si no, solo los suyos. Orden: principal primero, luego por nombre. */
export async function listarFondos(usuario: UsuarioConRol, f: { incluirInactivos?: boolean } = {}): Promise<FondoVista[]> {
  const todo = (await veTodo(usuario)) || (await puede(usuario, "cajamenor.configurar"));
  let titularId: number | undefined;
  if (!todo) {
    const t = await titularDeUsuario(usuario.id);
    if (!t) return [];
    titularId = t.id;
  }
  const filas = await prisma.fondoCajaMenor.findMany({
    where: { ...(titularId ? { titularId } : {}), ...(f.incluirInactivos ? {} : { activo: true }) },
    select: SELECT_FONDO, orderBy: [{ esPrincipal: "desc" }, { nombre: "asc" }],
  });
  return Promise.all(filas.map((x) => aVistaFondo(prisma, x)));
}

/** Fondos a cargo del usuario de sesión (activos e inactivos). */
export async function misFondos(usuario: UsuarioConRol): Promise<FondoVista[]> {
  const t = await titularDeUsuario(usuario.id);
  if (!t) return [];
  const filas = await prisma.fondoCajaMenor.findMany({ where: { titularId: t.id }, select: SELECT_FONDO, orderBy: [{ esPrincipal: "desc" }, { nombre: "asc" }] });
  return Promise.all(filas.map((x) => aVistaFondo(prisma, x)));
}

/** ¿El usuario es responsable de algún fondo? (consulta barata para el menú). */
export async function esResponsableDeFondo(usuario: UsuarioConRol): Promise<boolean> {
  return (await prisma.fondoCajaMenor.count({ where: { titular: { usuarioId: usuario.id } } })) > 0;
}

/** Fondos ACTIVOS del usuario de sesión, para el selector "imputar a" de Legalizar y del recibo. */
export async function fondosParaLegalizar(usuario: UsuarioConRol): Promise<FondoVista[]> {
  return (await misFondos(usuario)).filter((f) => f.activo);
}

export interface DetalleFondo {
  fondo: FondoVista;
  /** Gastos directos del fondo (incluye rechazados), más recientes primero. */
  gastos: SoporteVista[];
  reposiciones: {
    id: number; consecutivo: string; estado: EstadoReposicion; total: number; nSoportes: number;
    solicitadaEn: Date; fechaPago: string | null; origenPago: "CUENTA_BANCARIA" | "TARJETA_MADRE";
  }[];
}

/** Detalle de un fondo: de la responsable, o de cualquiera si ve todo. */
export async function detalleFondo(usuario: UsuarioConRol, fondoId: number): Promise<DetalleFondo> {
  const f = await prisma.fondoCajaMenor.findUnique({ where: { id: fondoId }, select: SELECT_FONDO });
  await exigirDuenioOVerTodo(usuario, f?.titularId ?? null, "El fondo");
  const verTodo = await veTodo(usuario);
  const [fondo, gastos, reps] = await Promise.all([
    aVistaFondo(prisma, f!),
    prisma.soporteCajaMenor.findMany({ where: { fondoId }, select: SELECT_SOPORTE, orderBy: { createdAt: "desc" }, take: 1000 }),
    prisma.reposicionCajaMenor.findMany({
      // Quien no ve todo solo ve las reposiciones propias (titularId guardado al solicitar), no las de un responsable anterior.
      where: { fondoId, ...(verTodo ? {} : { titularId: f!.titularId }) }, orderBy: { id: "desc" },
      select: { id: true, consecutivo: true, estado: true, total: true, nSoportes: true, solicitadaEn: true, fechaPago: true, origenPago: true },
    }),
  ]);
  return { fondo, gastos, reposiciones: reps.map((r) => ({ ...r, fechaPago: r.fechaPago ? fechaIso(r.fechaPago) : null })) };
}

// ---------------- Catálogo (Contabilidad) ----------------

async function validarFondo(tx: Tx, d: ReturnType<typeof fondoSchema.parse>, fondoId?: number): Promise<void> {
  const titular = await tx.titularCajaMenor.findUnique({ where: { id: d.titularId }, select: { activo: true, esTarjetaMadre: true, nombre: true } });
  if (!titular) throw new ErrorCajaMenor("El titular no existe.");
  if (d.activo && !titular.activo) throw new ErrorCajaMenor(`${titular.nombre} está inactivo: actívelo antes de asignarle un fondo activo.`);
  if (d.esPrincipal && !titular.esTarjetaMadre) throw new ErrorCajaMenor("El fondo principal debe estar a cargo del titular de la tarjeta madre.");
  if (d.esPrincipal) {
    const otro = await tx.fondoCajaMenor.findFirst({ where: { esPrincipal: true, ...(fondoId ? { id: { not: fondoId } } : {}) }, select: { nombre: true } });
    if (otro) throw new ErrorCajaMenor(`Ya existe un fondo principal (${otro.nombre}).`);
  }
  const mismo = await tx.fondoCajaMenor.findFirst({ where: { nombre: { equals: d.nombre, mode: "insensitive" }, ...(fondoId ? { id: { not: fondoId } } : {}) }, select: { id: true } });
  if (mismo) throw new ErrorCajaMenor("Ya existe un fondo con ese nombre.");
}

/** Crea un fondo fijo. Requiere cajamenor.configurar. */
export async function crearFondo(usuario: UsuarioConRol, input: FondoInput, ip?: string | null): Promise<{ fondoId: number }> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(fondoSchema, input);
  const fondoId = await conBloqueo(async (tx) => {
    await validarFondo(tx, d);
    return (await tx.fondoCajaMenor.create({ data: d })).id;
  });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.fondo.crear", entidad: "FondoCajaMenor", entidadId: fondoId, ip, valorNuevo: d });
  return { fondoId };
}

/**
 * Edita un fondo. Requiere cajamenor.configurar.
 * - Cambiar de responsable o desactivar exige que no queden gastos sin reponer
 *   ni reposiciones abiertas (los gastos son soportes de la responsable).
 *   Cambiar de responsable aplica también al principal: tampoco puede tener gastos
 *   EN_REVISION ni aprobados sin reponer.
 * - Un fondo de ciudad no baja su monto por debajo de lo gastado sin reponer.
 */
export async function editarFondo(usuario: UsuarioConRol, fondoId: number, input: FondoInput, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(fondoSchema, input);
  const antes = await conBloqueo(async (tx) => {
    const f = await tx.fondoCajaMenor.findUnique({ where: { id: fondoId } });
    if (!f) throw new ErrorCajaMenor("El fondo no existe.");
    await validarFondo(tx, d, fondoId);
    const saldo = await saldoDeFondo(tx, f);
    const abiertas = await tx.reposicionCajaMenor.count({ where: { fondoId, estado: { in: ["SOLICITADA", "APROBADA"] } } });
    const sinReponer = f.esPrincipal ? 0 : saldo.gastadoNoRepuesto;
    if ((d.titularId !== f.titularId || (!d.activo && f.activo)) && (sinReponer > 0 || abiertas > 0)) {
      throw new ErrorCajaMenor("El fondo tiene gastos sin reponer o reposiciones abiertas: repóngalos antes de cambiar la responsable o desactivarlo.");
    }
    if (d.titularId !== f.titularId) {
      // Aplica a CUALQUIER fondo (incluido el principal): sin gastos EN_REVISION ni aprobados sin reponer (reposición PAGADA).
      const pendientes = await tx.soporteCajaMenor.count({
        where: {
          AND: [
            { OR: [{ fondoId }, ...(f.esPrincipal ? [{ fondoId: null, aplicaciones: { some: {} } }] : [])] },
            { OR: [{ estado: "EN_REVISION" }, { estado: "APROBADO", OR: [{ reposicionId: null }, { reposicion: { estado: { not: "PAGADA" } } }] }] },
          ],
        },
      });
      if (pendientes > 0) {
        throw new ErrorCajaMenor(`El fondo tiene ${pendientes} gasto(s) en revisión o sin reponer: resuélvalos antes de cambiar la responsable.`);
      }
    }
    if (d.esPrincipal !== f.esPrincipal && (await tx.soporteCajaMenor.count({ where: { fondoId } })) + (await tx.reposicionCajaMenor.count({ where: { fondoId } })) > 0) {
      throw new ErrorCajaMenor("No se cambia el tipo (principal / ciudad) de un fondo con movimientos.");
    }
    if (!f.esPrincipal && d.monto < sinReponer) {
      throw new ErrorCajaMenor(`El monto no puede ser menor que lo gastado sin reponer ($${sinReponer.toLocaleString("es-CO")}).`);
    }
    await tx.fondoCajaMenor.update({ where: { id: fondoId }, data: d });
    return { nombre: f.nombre, ciudad: f.ciudad, titularId: f.titularId, monto: f.monto, umbralPct: f.umbralPct, esPrincipal: f.esPrincipal, activo: f.activo };
  });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.fondo.editar", entidad: "FondoCajaMenor", entidadId: fondoId, ip, valorAnterior: antes, valorNuevo: d });
}

// ---------------- Gasto en fondo (lo usan soportes.ts y recibos.ts) ----------------

/** Fondo del gasto + disponible sin contar `excluirSoporteId` (dentro de la transacción). */
export async function fondoParaGasto(tx: Tx, fondoId: number, excluirSoporteId?: number) {
  const f = await tx.fondoCajaMenor.findUnique({ where: { id: fondoId } });
  if (!f) return null;
  return { fondo: f, saldo: await saldoDeFondo(tx, f, excluirSoporteId) };
}

/** Foto del fondo para FONDO_UMBRAL. */
export async function datosFondoAviso(db: Db, fondoId: number): Promise<{ datos: DatosFondoAviso; ciclo: number; inicioCiclo: string }> {
  const f = await db.fondoCajaMenor.findUniqueOrThrow({ where: { id: fondoId }, select: SELECT_FONDO });
  const v = await aVistaFondo(db, f);
  return {
    datos: {
      fondoId: f.id, fondo: f.nombre, ciudad: f.ciudad, titularId: f.titularId, titular: f.titular.nombre, monto: f.monto, umbralPct: f.umbralPct,
      gastadoNoRepuesto: v.saldo.gastadoNoRepuesto, disponible: v.saldo.disponible, pctUsado: v.saldo.pctUsado, semaforo: v.saldo.semaforo,
      aprobadoSinReposicion: v.saldo.aprobadoSinReposicion,
    },
    ciclo: v.ciclo, inicioCiclo: v.inicioCiclo,
  };
}

/** Después de registrar o editar un gasto del fondo: encola FONDO_UMBRAL si llegó al umbral (una vez por ciclo). */
export async function avisarUmbralSiToca(tx: Tx, fondoId: number): Promise<void> {
  const { datos, ciclo, inicioCiclo } = await datosFondoAviso(tx, fondoId);
  const u = avisoFondoUmbral(datos, ciclo, inicioCiclo, hoyBogota());
  if (u) await encolarAviso(tx, u);
}

// ---------------- Arqueos ----------------

async function exigirVerFondo(usuario: UsuarioConRol, fondoId: number) {
  const f = await prisma.fondoCajaMenor.findUnique({ where: { id: fondoId }, select: { id: true, nombre: true, monto: true, esPrincipal: true, titularId: true } });
  await exigirDuenioOVerTodo(usuario, f?.titularId ?? null, "El fondo");
  return f!;
}

/**
 * Arqueo de un fondo de CIUDAD a una fecha (por omisión hoy):
 * monto = saldo de su tarjeta (digitado) + gastos no repuestos. La responsable o quien ve todo.
 */
export async function arqueoFondo(usuario: UsuarioConRol, fondoId: number, input: ArqueoInput): Promise<ArqueoFondo & { fondo: string }> {
  const d = parsear(arqueoSchema, input);
  const f = await exigirVerFondo(usuario, fondoId);
  if (f.esPrincipal) throw new ErrorCajaMenor("Para el fondo principal use el arqueo del fondo principal.");
  const corte = d.fecha ?? hoyBogota();
  const gastos = await gastosDelFondo(prisma, f.id);
  return { ...calcularArqueoFondo(f.monto, d.saldoTarjeta, gastos, corte), fondo: f.nombre };
}

/**
 * Arqueo del fondo PRINCIPAL (tarjeta madre) a una fecha (por omisión hoy):
 * monto = saldo tarjeta madre (digitado) + anticipos pendientes por legalizar
 *       + legalizaciones de anticipos aprobadas no repuestas + gastos directos no repuestos.
 * Requiere cajamenor.ver (o ser la responsable del principal).
 */
export async function arqueoFondoPrincipal(usuario: UsuarioConRol, input: ArqueoInput): Promise<ArqueoPrincipal & { fondo: string }> {
  const d = parsear(arqueoSchema, input);
  const p = await prisma.fondoCajaMenor.findFirst({ where: { esPrincipal: true }, select: { id: true } });
  if (!p) throw new ErrorCajaMenor("No hay fondo principal configurado.");
  const f = await exigirVerFondo(usuario, p.id);
  const a = await arqueoPrincipalCalculado(prisma, f, d.fecha ?? hoyBogota(), d.saldoTarjeta);
  return { ...a, fondo: f.nombre };
}

