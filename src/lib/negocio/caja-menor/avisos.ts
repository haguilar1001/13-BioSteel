// ==========================================================
// Caja menor Bink — avisos por correo: registro idempotente y despacho.
//
// Diseño (cola en la base, "outbox"):
// 1. Avisos de EVENTO (nueva transferencia, soporte sobre el tope, soporte
//    rechazado): la función de negocio llama `encolarAviso(tx, unidad)` DENTRO
//    de su transacción. Solo inserta una fila PENDIENTE (sin red), así que el
//    correo nunca bloquea ni revierte la operación; y si la operación se
//    revierte, el aviso tampoco queda.
// 2. Avisos PROGRAMADOS (por vencer, vencida, corte semanal): el cron llama
//    `procesarAvisosCajaMenor(enviar)`, que primero los calcula para hoy
//    (Bogotá) y los inserta como PENDIENTE (la clave única descarta los que
//    ya existen), y luego despacha TODO lo pendiente.
// 3. Despacho: reserva filas con UPDATE … FOR UPDATE SKIP LOCKED (dos crons a
//    la vez no envían lo mismo), las agrupa (un correo por `grupo`), resuelve
//    destinatarios, llama `enviar(lote)` y marca ENVIADO / OMITIDO / ERROR.
//    ERROR se reintenta hasta MAX_INTENTOS_AVISO, pero solo pasada 1 hora desde
//    el último intento; una reserva de más de 30 min (proceso caído) se vuelve
//    a tomar y, si ya agotó los intentos, pasa a ERROR definitivo.
// Para que los avisos de evento salgan "al momento", la acción de servidor
// puede llamar `procesarAvisosCajaMenor(enviar, { programados: false })`
// DESPUÉS de la operación (sin await o con try/catch); si no, salen en el
// próximo cron.
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { UsuarioConRol } from "@/lib/auth/session";
import { cargarTransferencias, exigir, leerConfig, type TransferenciaVista, type Tx } from "./acceso";
import {
  ESPERA_REINTENTO_ERROR_MIN, MAX_INTENTOS_AVISO, RESERVA_VENCIDA_MIN, agruparAvisos, avisoCorteSemanal, avisosDeVencimiento, resolverDestinatarios,
  type DatosSoporteAviso, type DatosTransferenciaAviso, type Destinatarios, type FilaAvisoReservada,
  type FilaCorteSemanal, type LoteAviso, type TipoAviso, type UnidadAviso,
} from "./avisos-reglas";
import { ETIQUETA_TIPO_SOPORTE, formatoRecibo, type TipoSoporte } from "./reglas";
import { fechaDb, fechaIso, hoyBogota, resumirColaborador } from "./saldos";
// Ciclo de módulos avisos ↔ fondos: solo funciones usadas en tiempo de llamada.
import { saldoDeFondo } from "./fondos";

type Db = Tx | typeof prisma;

// ---------------- Registro ----------------

function aFila(u: UnidadAviso): Prisma.AvisoCajaMenorCreateManyInput {
  return {
    clave: u.clave, tipo: u.tipo, referencia: u.referencia, fecha: fechaDb(u.fecha), grupo: u.grupo,
    titularId: u.titularId, datos: u.datos as unknown as Prisma.InputJsonValue,
  };
}

/**
 * Encola avisos como PENDIENTE dentro de la transacción de negocio. Idempotente:
 * una clave que ya existe se ignora (no lanza). No envía nada.
 */
export async function encolarAviso(tx: Tx, ...unidades: UnidadAviso[]): Promise<void> {
  if (unidades.length === 0) return;
  await tx.avisoCajaMenor.createMany({ data: unidades.map(aFila), skipDuplicates: true });
}

/** Igual que encolarAviso, fuera de una transacción. Devuelve cuántas filas nuevas se crearon. */
export async function registrarAvisos(unidades: readonly UnidadAviso[], db: Db = prisma): Promise<number> {
  if (unidades.length === 0) return 0;
  const r = await db.avisoCajaMenor.createMany({ data: unidades.map(aFila), skipDuplicates: true });
  return r.count;
}

/** ¿Ese aviso ya se entregó (ENVIADO) o se dio por cerrado sin destinatarios (OMITIDO)? */
export async function yaEnviado(clave: string, db: Db = prisma): Promise<boolean> {
  const a = await db.avisoCajaMenor.findUnique({ where: { clave }, select: { estado: true } });
  return a?.estado === "ENVIADO" || a?.estado === "OMITIDO";
}

/** Marca filas como ENVIADO (o OMITIDO si no hubo a quién enviar). */
export async function marcarAvisoEnviado(ids: readonly number[], destinatarios: Destinatarios, db: Db = prisma): Promise<void> {
  if (ids.length === 0) return;
  await db.avisoCajaMenor.updateMany({
    where: { id: { in: [...ids] } },
    data: {
      estado: destinatarios.para.length > 0 ? "ENVIADO" : "OMITIDO",
      destinatarios: destinatarios as unknown as Prisma.InputJsonValue,
      error: null, procesadoEn: new Date(),
    },
  });
}

/** Marca filas con ERROR de envío (se reintentan hasta MAX_INTENTOS_AVISO). */
export async function marcarAvisoError(ids: readonly number[], error: string, destinatarios?: Destinatarios, db: Db = prisma): Promise<void> {
  if (ids.length === 0) return;
  await db.avisoCajaMenor.updateMany({
    where: { id: { in: [...ids] } },
    data: {
      estado: "ERROR", error: error.slice(0, 500), procesadoEn: new Date(),
      ...(destinatarios ? { destinatarios: destinatarios as unknown as Prisma.InputJsonValue } : {}),
    },
  });
}

// ---------------- Datos de los avisos de evento ----------------

/** Foto de una transferencia para NUEVA_TRANSFERENCIA. */
export async function datosTransferenciaAviso(tx: Db, transferenciaId: number, hoy = hoyBogota()): Promise<DatosTransferenciaAviso> {
  const [t] = await cargarTransferencias({ id: transferenciaId }, { db: tx, hoy });
  if (!t) throw new Error(`Transferencia ${transferenciaId} no existe`);
  const titular = await tx.titularCajaMenor.findUniqueOrThrow({ where: { id: t.titularId }, select: { nombre: true } });
  return {
    transferenciaId: t.id, consecutivo: t.consecutivo, titularId: t.titularId, titular: titular.nombre, fecha: t.fecha,
    valor: t.valor, concepto: t.concepto, fechaVencimiento: t.fechaVencimiento,
    saldoPorLegalizar: Math.max(t.saldos.comprometido, 0), diasParaVencer: t.diasParaVencer,
  };
}

/** Foto de un soporte para SOBRE_TOPE y SOPORTE_RECHAZADO (saldos ya recalculados dentro de la transacción). */
export async function datosSoporteAviso(tx: Db, soporteId: number, motivo?: string): Promise<DatosSoporteAviso> {
  const s = await tx.soporteCajaMenor.findUniqueOrThrow({
    where: { id: soporteId },
    select: {
      id: true, titularId: true, tipo: true, valor: true, fechaGasto: true, tercero: true, justificacion: true, updatedAt: true,
      titular: { select: { nombre: true } }, rubro: { select: { nombre: true } },
      archivo: { select: { id: true } }, recibo: { select: { numero: true } },
      aplicaciones: { select: { valor: true, transferenciaId: true } },
      fondo: { select: { id: true, nombre: true, monto: true, umbralPct: true, esPrincipal: true } },
    },
  });
  const ts = await cargarTransferencias({ id: { in: s.aplicaciones.map((a) => a.transferenciaId) } }, { db: tx });
  const porId = new Map(ts.map((t) => [t.id, t]));
  return {
    soporteId: s.id, titularId: s.titularId, titular: s.titular.nombre,
    tipoSoporte: ETIQUETA_TIPO_SOPORTE[s.tipo as TipoSoporte], valor: s.valor, fechaGasto: fechaIso(s.fechaGasto),
    tercero: s.tercero, rubro: s.rubro.nombre, justificacion: s.justificacion,
    ...(motivo !== undefined ? { motivo } : {}),
    recibo: s.recibo ? formatoRecibo(s.recibo.numero) : null,
    transferencias: s.aplicaciones.map((a) => {
      const t = porId.get(a.transferenciaId);
      return { consecutivo: t?.consecutivo ?? `#${a.transferenciaId}`, valorAplicado: a.valor, saldoPorLegalizar: t ? Math.max(t.saldos.comprometido, 0) : undefined };
    }),
    tieneArchivo: s.archivo != null,
    version: s.updatedAt.getTime(),
    fondo: s.fondo ? { id: s.fondo.id, nombre: s.fondo.nombre, disponible: (await saldoDeFondo(tx, s.fondo)).disponible } : null,
  };
}

// ---------------- Avisos programados ----------------

/**
 * Calcula los avisos programados de `hoy` (por vencer, vencida y, lunes o
 * martes, el corte semanal) y los inserta como PENDIENTE. Idempotente.
 * Devuelve las unidades calculadas y cuántas eran nuevas.
 */
export async function generarAvisosProgramados(hoy = hoyBogota()): Promise<{ unidades: UnidadAviso[]; nuevas: number }> {
  const config = await leerConfig();
  const [ts, titulares] = await Promise.all([
    cargarTransferencias({}, { config, hoy }),
    prisma.titularCajaMenor.findMany({ select: { id: true, nombre: true } }),
  ]);
  const nombre = new Map(titulares.map((t) => [t.id, t.nombre]));
  const unidades = avisosDeVencimiento(ts.map((t) => ({
    id: t.id, consecutivo: t.consecutivo, titularId: t.titularId, titular: nombre.get(t.titularId) ?? "", fecha: t.fecha,
    valor: t.valor, concepto: t.concepto, estado: t.estado, fechaVencimiento: t.fechaVencimiento, saldoComprometido: t.saldos.comprometido,
  })), hoy);

  const porTitular = new Map<number, TransferenciaVista[]>();
  for (const t of ts) porTitular.set(t.titularId, [...(porTitular.get(t.titularId) ?? []), t]);
  const filas: FilaCorteSemanal[] = [...porTitular.entries()].map(([titularId, l]) => {
    const r = resumirColaborador(titularId, l);
    return {
      titularId, titular: nombre.get(titularId) ?? "", saldoPendiente: r.saldoContable, saldoPorLegalizar: Math.max(r.saldoComprometido, 0),
      nVencidas: r.nVencidas, valorVencido: r.valorVencido,
      masAntigua: r.masAntiguaSinLegalizar ? { consecutivo: r.masAntiguaSinLegalizar.consecutivo, fecha: r.masAntiguaSinLegalizar.fecha, dias: r.masAntiguaSinLegalizar.dias } : null,
    };
  });
  const corte = avisoCorteSemanal(filas, hoy);
  if (corte) unidades.push(corte);
  return { unidades, nuevas: await registrarAvisos(unidades) };
}

// ---------------- Despacho ----------------

/**
 * Reserva hasta `limite` filas para enviar (PENDIENTE, ERROR con reintentos tras 1 hora, o reservas viejas).
 * Lo mismo que decidirReintentoAviso. Antes, un ENVIANDO atascado con intentos agotados pasa a ERROR definitivo.
 */
export async function reservarAvisos(limite = 200): Promise<FilaAvisoReservada[]> {
  await prisma.$executeRaw`
    UPDATE "AvisoCajaMenor" SET "estado" = 'ERROR', "procesadoEn" = now(),
      "error" = 'Envío atascado: se agotaron los intentos (proceso interrumpido).'
    WHERE "estado" = 'ENVIANDO' AND "intentos" >= ${MAX_INTENTOS_AVISO}
      AND "reservadoEn" < now() - make_interval(mins => ${RESERVA_VENCIDA_MIN}::int)`;
  const filas = await prisma.$queryRaw<{
    id: number; clave: string; tipo: string; referencia: string; fecha: Date; grupo: string; titularId: number | null; datos: unknown;
  }[]>`
    UPDATE "AvisoCajaMenor" SET "estado" = 'ENVIANDO', "reservadoEn" = now(), "intentos" = "intentos" + 1
    WHERE "id" IN (
      SELECT "id" FROM "AvisoCajaMenor"
      WHERE "estado" = 'PENDIENTE'
         OR ("estado" = 'ERROR' AND "intentos" < ${MAX_INTENTOS_AVISO}
             AND ("procesadoEn" IS NULL OR "procesadoEn" < now() - make_interval(mins => ${ESPERA_REINTENTO_ERROR_MIN}::int)))
         OR ("estado" = 'ENVIANDO' AND "reservadoEn" < now() - make_interval(mins => ${RESERVA_VENCIDA_MIN}::int) AND "intentos" < ${MAX_INTENTOS_AVISO})
      ORDER BY "id" LIMIT ${limite}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "clave", "tipo"::text AS "tipo", "referencia", "fecha", "grupo", "titularId", "datos"`;
  return filas.map((f) => ({
    id: f.id, clave: f.clave, tipo: f.tipo as TipoAviso, referencia: f.referencia, fecha: fechaIso(f.fecha),
    grupo: f.grupo, titularId: f.titularId, datos: f.datos as FilaAvisoReservada["datos"],
  }));
}

/**
 * SOBRE_TOPE al despachar: datos ACTUALES del soporte (pudo editarse o resolverse desde que se encoló).
 * null = ya no está pendiente de Gerencia (aprobado, rechazado, eliminado o sin sobre-tope): se omite.
 */
async function datosActualesSobreTope(soporteId: number): Promise<DatosSoporteAviso | null> {
  const s = await prisma.soporteCajaMenor.findUnique({ where: { id: soporteId }, select: { estado: true, sobreTope: true, aprobGerenciaPorId: true } });
  if (!s || s.estado !== "EN_REVISION" || !s.sobreTope || s.aprobGerenciaPorId != null) return null;
  return datosSoporteAviso(prisma, soporteId);
}

/** Correos de usuarios ACTIVOS cuyo rol tiene el permiso (alcance distinto de "ninguno"). */
export async function correosConPermiso(clave: "cajamenor.revisar" | "cajamenor.aprobar_tope"): Promise<string[]> {
  const us = await prisma.usuario.findMany({
    where: { activo: true, rol: { permisos: { some: { alcance: { not: "ninguno" }, permiso: { clave } } } } },
    select: { email: true },
  });
  return us.map((u) => u.email);
}

/** Correo del usuario activo vinculado al titular, o null. */
export async function correoDeTitular(titularId: number): Promise<string | null> {
  const t = await prisma.titularCajaMenor.findUnique({ where: { id: titularId }, select: { usuario: { select: { email: true, activo: true } } } });
  return t?.usuario?.activo ? t.usuario.email : null;
}

export interface LoteAvisoListo extends LoteAviso {
  destinatarios: Destinatarios;
}

/**
 * Lo implementa quien envía el correo: arma asunto/HTML según `lote.tipo` y
 * `lote.unidades[].datos` y envía a `destinatarios.para` con copia a
 * `destinatarios.cc`. Debe LANZAR si el envío falla (el lote queda ERROR).
 */
export type EnviarAvisoCajaMenor = (lote: LoteAvisoListo) => Promise<void>;

export interface ResultadoAvisos {
  hoy: string;
  generados: number; // unidades programadas nuevas
  reservados: number;
  lotes: number;
  enviados: number;
  omitidos: number;
  errores: number;
  detalle: { grupo: string; tipo: TipoAviso; estado: "ENVIADO" | "OMITIDO" | "ERROR"; para: number; error?: string }[];
}

/**
 * Proceso completo de avisos (para el cron diario y para despachar después de
 * una operación). `programados: false` solo despacha lo pendiente.
 */
export async function procesarAvisosCajaMenor(
  enviar: EnviarAvisoCajaMenor,
  opts: { hoy?: string; programados?: boolean; limite?: number } = {},
): Promise<ResultadoAvisos> {
  const hoy = opts.hoy ?? hoyBogota();
  const generados = opts.programados === false ? 0 : (await generarAvisosProgramados(hoy)).nuevas;
  const filas = await reservarAvisos(opts.limite ?? 200);
  const lotes = agruparAvisos(filas);
  const r: ResultadoAvisos = { hoy, generados, reservados: filas.length, lotes: lotes.length, enviados: 0, omitidos: 0, errores: 0, detalle: [] };
  if (lotes.length === 0) return r;

  const [contabilidad, gerencia] = await Promise.all([correosConPermiso("cajamenor.revisar"), correosConPermiso("cajamenor.aprobar_tope")]);
  const colab = new Map<number, string | null>();
  for (const lote of lotes) {
    let colaborador: string | null = null;
    if (lote.tipo === "SOBRE_TOPE") {
      const vigentes: typeof lote.unidades = [];
      for (const u of lote.unidades) {
        const datos = await datosActualesSobreTope((u.datos as DatosSoporteAviso).soporteId);
        if (datos) vigentes.push({ ...u, datos });
      }
      if (vigentes.length === 0) {
        await marcarAvisoEnviado(lote.ids, { para: [], cc: [], omitidos: ["el soporte ya no está pendiente de Gerencia"] });
        r.omitidos++;
        r.detalle.push({ grupo: lote.grupo, tipo: lote.tipo, estado: "OMITIDO", para: 0 });
        continue;
      }
      lote.unidades = vigentes;
    }
    if (lote.titularId != null) {
      if (!colab.has(lote.titularId)) colab.set(lote.titularId, await correoDeTitular(lote.titularId));
      colaborador = colab.get(lote.titularId) ?? null;
    }
    const destinatarios = resolverDestinatarios(lote.tipo, { colaborador, contabilidad, gerencia });
    if (destinatarios.para.length === 0) {
      await marcarAvisoEnviado(lote.ids, destinatarios); // queda OMITIDO, con el motivo en destinatarios.omitidos
      r.omitidos++;
      r.detalle.push({ grupo: lote.grupo, tipo: lote.tipo, estado: "OMITIDO", para: 0 });
      continue;
    }
    try {
      await enviar({ ...lote, destinatarios });
      await marcarAvisoEnviado(lote.ids, destinatarios);
      r.enviados++;
      r.detalle.push({ grupo: lote.grupo, tipo: lote.tipo, estado: "ENVIADO", para: destinatarios.para.length });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await marcarAvisoError(lote.ids, msg, destinatarios);
      r.errores++;
      r.detalle.push({ grupo: lote.grupo, tipo: lote.tipo, estado: "ERROR", para: destinatarios.para.length, error: msg.slice(0, 200) });
    }
  }
  return r;
}

/** Bitácora de avisos (pantalla de configuración). Requiere cajamenor.configurar. */
export async function listarAvisos(
  usuario: UsuarioConRol,
  f: { estado?: "PENDIENTE" | "ENVIANDO" | "ENVIADO" | "OMITIDO" | "ERROR"; tipo?: TipoAviso; limite?: number } = {},
) {
  await exigir(usuario, "cajamenor.configurar");
  return prisma.avisoCajaMenor.findMany({
    where: { ...(f.estado ? { estado: f.estado } : {}), ...(f.tipo ? { tipo: f.tipo } : {}) },
    select: { id: true, clave: true, tipo: true, fecha: true, estado: true, destinatarios: true, intentos: true, error: true, creadoEn: true, procesadoEn: true },
    orderBy: { id: "desc" },
    take: Math.min(Math.max(f.limite ?? 200, 1), 1000),
  });
}
