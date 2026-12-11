// ==========================================================
// Caja menor Bink — soportes de legalización.
// - El titular (usuario de sesión) crea, edita y elimina SUS soportes mientras
//   están EN_REVISION. El titular se toma de la sesión, nunca del formulario.
// - Contabilidad (cajamenor.revisar) aprueba, rechaza y reversa.
// - Gerencia (cajamenor.aprobar_tope) aprueba o rechaza SOLO los sobre el tope.
// - Sobre el tope: dos aprobaciones de personas distintas; nadie revisa lo propio.
// Todo bajo pg_advisory_xact_lock y auditado.
// ==========================================================
import "server-only";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { prisma } from "@/lib/db";
import { cargarTransferencias, conBloqueo, exigir, exigirTitular, leerConfig, type Tx } from "./acceso";
import {
  ErrorCajaMenor, archivoObligatorio, claveDuplicado, decidirAprobacion, motivoSchema, parsear, reglaTope,
  soporteSchema, validarAplicaciones, validarEdicionPorDuenio, validarNoFutura, validarRechazo, validarReversa,
  type RolRevision, type SoporteDatos, type SoporteInput, type SoporteParaRevision,
} from "./reglas";
import { fechaDb, hoyBogota, type EstadoSoporte } from "./saldos";
import type { ArchivoValidado } from "./archivos";

export interface ResultadoSoporte {
  soporteId: number;
  sobreTope: boolean;
  /** Avisos que no bloquean (posible duplicado NIT + número). */
  avisos: string[];
}

/** ¿Hay otro soporte no rechazado con el mismo NIT + número? (aviso, no bloqueo). */
export async function buscarPosibleDuplicado(
  terceroDoc: string,
  numero: string | null | undefined,
  excluirSoporteId?: number,
  db: Tx | typeof prisma = prisma,
): Promise<{ id: number; titular: string; fechaGasto: Date; valor: number } | null> {
  const clave = claveDuplicado(terceroDoc, numero);
  if (!clave) return null;
  const s = await db.soporteCajaMenor.findFirst({
    where: { claveDuplicado: clave, estado: { not: "RECHAZADO" }, ...(excluirSoporteId ? { id: { not: excluirSoporteId } } : {}) },
    select: { id: true, fechaGasto: true, valor: true, titular: { select: { nombre: true } } },
  });
  return s ? { id: s.id, titular: s.titular.nombre, fechaGasto: s.fechaGasto, valor: s.valor } : null;
}

/** Validaciones comunes de crear/editar, dentro de la transacción. */
async function validarContenido(
  tx: Tx,
  titularId: number,
  d: SoporteDatos,
  tieneArchivo: boolean,
  excluirSoporteId?: number,
  rubroActualId?: number,
): Promise<{ sobreTope: boolean; avisos: string[]; clave: string | null }> {
  validarNoFutura(d.fechaGasto, hoyBogota(), "La fecha del gasto");
  if (archivoObligatorio(d.tipo) && !tieneArchivo) throw new ErrorCajaMenor("Adjunte la foto o el PDF del soporte.");
  const config = await leerConfig(tx);
  const { sobreTope } = reglaTope(d.valor, config.topeSoporte, d.justificacion);

  const rubro = await tx.rubroCajaMenor.findUnique({ where: { id: d.rubroId } });
  // Al editar se acepta el rubro inactivo si es el mismo que el soporte ya tenía.
  if (!rubro || (!rubro.activo && rubro.id !== rubroActualId)) throw new ErrorCajaMenor("El rubro no existe o está inactivo.");

  // Solo transferencias del MISMO titular; el disponible excluye lo que este soporte ya aplicaba.
  const ids = d.aplicaciones.map((a) => a.transferenciaId);
  const ts = await cargarTransferencias({ id: { in: ids }, titularId }, { db: tx, config, excluirSoporteId });
  validarAplicaciones(d.valor, d.aplicaciones, new Map(ts.map((t) => [t.id, t.saldos.comprometido])));

  const avisos: string[] = [];
  const dup = await buscarPosibleDuplicado(d.terceroDoc, d.numero, excluirSoporteId, tx);
  if (dup) avisos.push(`Posible duplicado: la factura ${d.numero} de este NIT ya está en otro soporte (${dup.titular}).`);
  return { sobreTope, avisos, clave: claveDuplicado(d.terceroDoc, d.numero) };
}

/**
 * El titular de sesión registra un soporte y lo reparte entre sus transferencias.
 * Queda EN_REVISION. `archivo` obligatorio salvo RECIBO_CAJA_MENOR.
 */
export async function crearSoporte(
  usuario: UsuarioConRol,
  input: SoporteInput,
  archivo: ArchivoValidado | null,
  ip?: string | null,
): Promise<ResultadoSoporte> {
  const d = parsear(soporteSchema, input);
  const r = await conBloqueo(async (tx) => {
    const titular = await exigirTitular(usuario, tx);
    const v = await validarContenido(tx, titular.id, d, !!archivo);
    const s = await tx.soporteCajaMenor.create({
      data: {
        titularId: titular.id,
        tipo: d.tipo,
        rubroId: d.rubroId,
        fechaGasto: fechaDb(d.fechaGasto),
        valor: d.valor,
        tercero: d.tercero,
        terceroDoc: d.terceroDoc,
        detalle: d.detalle,
        numero: d.numero ?? null,
        cufe: d.cufe ?? null,
        claveDuplicado: v.clave,
        justificacion: d.justificacion ?? null,
        sobreTope: v.sobreTope,
        registradoPorId: usuario.id,
        aplicaciones: { create: d.aplicaciones.map((a) => ({ transferenciaId: a.transferenciaId, valor: a.valor })) },
      },
    });
    if (archivo) await tx.archivoCajaMenor.create({ data: { soporteId: s.id, ...archivo, subidoPorId: usuario.id } });
    return { soporteId: s.id, sobreTope: v.sobreTope, avisos: v.avisos };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.soporte.crear", entidad: "SoporteCajaMenor", entidadId: r.soporteId, ip,
    valorNuevo: { ...d, sobreTope: r.sobreTope, archivo: archivo ? { nombre: archivo.nombreArchivo, mime: archivo.mime, tamano: archivo.tamano } : null, avisos: r.avisos },
  });
  return r;
}

async function cargarSoporteDelDuenio(tx: Tx, usuario: UsuarioConRol, soporteId: number) {
  const titular = await exigirTitular(usuario, tx);
  const s = await tx.soporteCajaMenor.findUnique({
    where: { id: soporteId },
    include: { aplicaciones: { select: { transferenciaId: true, valor: true } }, archivo: { select: { id: true } } },
  });
  // Mismo mensaje si no existe o es de otro: no revela soportes ajenos.
  if (!s || s.titularId !== titular.id) throw new ErrorCajaMenor("El soporte no existe.");
  validarEdicionPorDuenio(s.estado as EstadoSoporte);
  return { titular, s };
}

/**
 * El dueño edita un soporte EN_REVISION (reemplaza datos y reparto).
 * Borra las aprobaciones parciales que tuviera (Contabilidad o Gerencia deben
 * volver a revisar). `archivo`: undefined = conservar; ArchivoValidado = reemplazar.
 */
export async function editarSoporte(
  usuario: UsuarioConRol,
  soporteId: number,
  input: SoporteInput,
  archivo?: ArchivoValidado,
  ip?: string | null,
): Promise<ResultadoSoporte> {
  const d = parsear(soporteSchema, input);
  const r = await conBloqueo(async (tx) => {
    const { titular, s } = await cargarSoporteDelDuenio(tx, usuario, soporteId);
    const v = await validarContenido(tx, titular.id, d, !!archivo || s.archivo != null, soporteId, s.rubroId);
    await tx.aplicacionSoporteCajaMenor.deleteMany({ where: { soporteId } });
    await tx.soporteCajaMenor.update({
      where: { id: soporteId },
      data: {
        tipo: d.tipo,
        rubroId: d.rubroId,
        fechaGasto: fechaDb(d.fechaGasto),
        valor: d.valor,
        tercero: d.tercero,
        terceroDoc: d.terceroDoc,
        detalle: d.detalle,
        numero: d.numero ?? null,
        cufe: d.cufe ?? null,
        claveDuplicado: v.clave,
        justificacion: d.justificacion ?? null,
        sobreTope: v.sobreTope,
        aprobContabilidadPorId: null, aprobContabilidadEn: null,
        aprobGerenciaPorId: null, aprobGerenciaEn: null,
        aplicaciones: { create: d.aplicaciones.map((a) => ({ transferenciaId: a.transferenciaId, valor: a.valor })) },
      },
    });
    if (archivo) {
      await tx.archivoCajaMenor.deleteMany({ where: { soporteId } });
      await tx.archivoCajaMenor.create({ data: { soporteId, ...archivo, subidoPorId: usuario.id } });
    }
    const antes = { tipo: s.tipo, rubroId: s.rubroId, fechaGasto: s.fechaGasto, valor: s.valor, tercero: s.tercero, terceroDoc: s.terceroDoc,
      numero: s.numero, aplicaciones: s.aplicaciones, aprobContabilidadPorId: s.aprobContabilidadPorId, aprobGerenciaPorId: s.aprobGerenciaPorId };
    return { soporteId, sobreTope: v.sobreTope, avisos: v.avisos, antes };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.soporte.editar", entidad: "SoporteCajaMenor", entidadId: soporteId, ip,
    valorAnterior: r.antes, valorNuevo: { ...d, archivoReemplazado: !!archivo },
  });
  return { soporteId: r.soporteId, sobreTope: r.sobreTope, avisos: r.avisos };
}

/** El dueño elimina un soporte EN_REVISION (con su reparto y archivo). Auditado con su contenido. */
export async function eliminarSoporte(usuario: UsuarioConRol, soporteId: number, ip?: string | null): Promise<void> {
  const antes = await conBloqueo(async (tx) => {
    const { s } = await cargarSoporteDelDuenio(tx, usuario, soporteId);
    await tx.soporteCajaMenor.delete({ where: { id: soporteId } });
    return { tipo: s.tipo, valor: s.valor, tercero: s.tercero, terceroDoc: s.terceroDoc, numero: s.numero, fechaGasto: s.fechaGasto, aplicaciones: s.aplicaciones };
  });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.soporte.eliminar", entidad: "SoporteCajaMenor", entidadId: soporteId, ip, valorAnterior: antes });
}

// ---------------- Revisión ----------------

/** Versión del soporte (updatedAt en ms) que ve el revisor; viaja en un campo oculto del formulario. */
export const versionSoporte = (updatedAt: Date): string => String(updatedAt.getTime());

async function cargarParaRevision(tx: Tx, soporteId: number, version?: string): Promise<SoporteParaRevision & { id: number; valor: number }> {
  const s = await tx.soporteCajaMenor.findUnique({
    where: { id: soporteId },
    select: {
      id: true, estado: true, sobreTope: true, valor: true, registradoPorId: true, updatedAt: true,
      aprobContabilidadPorId: true, aprobGerenciaPorId: true,
      titular: { select: { usuarioId: true } },
    },
  });
  if (!s) throw new ErrorCajaMenor("El soporte no existe.");
  // Lo aprobado/rechazado debe ser lo que el revisor vio: si el dueño lo editó en el medio, se rechaza.
  if (version !== undefined && versionSoporte(s.updatedAt) !== version) throw new ErrorCajaMenor("El soporte fue modificado; recargue la página.");
  return {
    id: s.id, valor: s.valor, estado: s.estado as EstadoSoporte, sobreTope: s.sobreTope,
    aprobContabilidadPorId: s.aprobContabilidadPorId, aprobGerenciaPorId: s.aprobGerenciaPorId,
    registradoPorId: s.registradoPorId, titularUsuarioId: s.titular.usuarioId,
  };
}

const permisoDe = (como: RolRevision): "cajamenor.aprobar_tope" | "cajamenor.revisar" =>
  como === "GERENCIA" ? "cajamenor.aprobar_tope" : "cajamenor.revisar";

/**
 * Aprueba un soporte como CONTABILIDAD o GERENCIA (según el permiso del rol).
 * Devuelve el estado resultante: APROBADO, o EN_REVISION si falta la otra aprobación.
 */
export async function aprobarSoporte(
  usuario: UsuarioConRol,
  soporteId: number,
  como: RolRevision,
  version: string,
  ip?: string | null,
): Promise<{ estado: EstadoSoporte }> {
  await exigir(usuario, permisoDe(como));
  const r = await conBloqueo(async (tx) => {
    const s = await cargarParaRevision(tx, soporteId, version);
    const dec = decidirAprobacion(s, como, usuario.id);
    const ahora = new Date();
    await tx.soporteCajaMenor.update({
      where: { id: soporteId },
      data: {
        estado: dec.nuevoEstado,
        ...(dec.campo === "GERENCIA"
          ? { aprobGerenciaPorId: usuario.id, aprobGerenciaEn: ahora }
          : { aprobContabilidadPorId: usuario.id, aprobContabilidadEn: ahora }),
      },
    });
    return { estado: dec.nuevoEstado, sobreTope: s.sobreTope, valor: s.valor };
  });
  await auditar({
    usuarioId: usuario.id, accion: `cajamenor.soporte.aprobar.${como.toLowerCase()}`, entidad: "SoporteCajaMenor", entidadId: soporteId, ip,
    valorNuevo: r,
  });
  return { estado: r.estado };
}

/**
 * Rechaza un soporte EN_REVISION con motivo (5–500). El saldo vuelve a la
 * transferencia (un rechazado no cuenta). Gerencia solo rechaza sobre el tope.
 */
export async function rechazarSoporte(
  usuario: UsuarioConRol,
  soporteId: number,
  motivo: string,
  como: RolRevision,
  version: string,
  ip?: string | null,
): Promise<void> {
  await exigir(usuario, permisoDe(como));
  const m = parsear(motivoSchema, motivo);
  const valor = await conBloqueo(async (tx) => {
    const s = await cargarParaRevision(tx, soporteId, version);
    validarRechazo(s, como, usuario.id);
    await tx.soporteCajaMenor.update({
      where: { id: soporteId },
      data: { estado: "RECHAZADO", motivoRechazo: m, rechazadoPorId: usuario.id, rechazadoEn: new Date() },
    });
    return s.valor;
  });
  await auditar({
    usuarioId: usuario.id, accion: `cajamenor.soporte.rechazar.${como.toLowerCase()}`, entidad: "SoporteCajaMenor", entidadId: soporteId, ip,
    valorNuevo: { motivo: m, valor },
  });
}

/**
 * Contabilidad reversa un soporte APROBADO: vuelve a EN_REVISION y pierde las
 * dos aprobaciones. No cambia el saldo comprometido (aprobado y en revisión
 * cuentan igual); el contable vuelve a subir.
 */
export async function reversarSoporte(
  usuario: UsuarioConRol,
  soporteId: number,
  motivo: string,
  ip?: string | null,
): Promise<void> {
  await exigir(usuario, "cajamenor.revisar");
  const m = parsear(motivoSchema, motivo);
  const antes = await conBloqueo(async (tx) => {
    const s = await cargarParaRevision(tx, soporteId);
    validarReversa(s, usuario.id);
    const previo = await tx.soporteCajaMenor.findUniqueOrThrow({
      where: { id: soporteId },
      select: { aprobContabilidadPorId: true, aprobContabilidadEn: true, aprobGerenciaPorId: true, aprobGerenciaEn: true },
    });
    await tx.soporteCajaMenor.update({
      where: { id: soporteId },
      data: { estado: "EN_REVISION", aprobContabilidadPorId: null, aprobContabilidadEn: null, aprobGerenciaPorId: null, aprobGerenciaEn: null },
    });
    return previo;
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.soporte.reversar", entidad: "SoporteCajaMenor", entidadId: soporteId, ip,
    valorAnterior: { estado: "APROBADO", ...antes }, valorNuevo: { estado: "EN_REVISION", motivo: m },
  });
}
