// ==========================================================
// Caja menor Bink — rubros, parámetros y titulares (cajamenor.configurar).
// ==========================================================
import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { exigir, leerConfig, type ConfigCM } from "./acceso";
import { ErrorCajaMenor, configSchema, parsear, rubroSchema, titularSchema, type ConfigInput, type RubroInput, type TitularInput } from "./reglas";
import { fechaDb } from "./saldos";

/** Rubros para listas y configuración. `soloActivos` para el formulario de legalizar. */
export async function listarRubros(soloActivos = false) {
  return prisma.rubroCajaMenor.findMany({
    where: soloActivos ? { activo: true } : undefined,
    select: { id: true, nombre: true, cuentaSiesa: true, orden: true, activo: true, _count: { select: { soportes: true } } },
    orderBy: [{ orden: "asc" }, { nombre: "asc" }],
  });
}

function esUnico(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

export async function crearRubro(usuario: UsuarioConRol, input: RubroInput, ip?: string | null): Promise<{ rubroId: number }> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(rubroSchema, input);
  try {
    const r = await prisma.rubroCajaMenor.create({ data: d });
    await auditar({ usuarioId: usuario.id, accion: "cajamenor.rubro.crear", entidad: "RubroCajaMenor", entidadId: r.id, ip, valorNuevo: d });
    return { rubroId: r.id };
  } catch (e) {
    if (esUnico(e)) throw new ErrorCajaMenor("Ya existe un rubro con ese nombre.");
    throw e;
  }
}

/** Renombra, cambia cuenta Siesa / orden o activa-desactiva. */
export async function editarRubro(usuario: UsuarioConRol, rubroId: number, input: RubroInput, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(rubroSchema, input);
  const antes = await prisma.rubroCajaMenor.findUnique({ where: { id: rubroId } });
  if (!antes) throw new ErrorCajaMenor("El rubro no existe.");
  try {
    await prisma.rubroCajaMenor.update({ where: { id: rubroId }, data: d });
  } catch (e) {
    if (esUnico(e)) throw new ErrorCajaMenor("Ya existe un rubro con ese nombre.");
    throw e;
  }
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.rubro.editar", entidad: "RubroCajaMenor", entidadId: rubroId, ip,
    valorAnterior: { nombre: antes.nombre, cuentaSiesa: antes.cuentaSiesa, orden: antes.orden, activo: antes.activo }, valorNuevo: d });
}

/** Borra un rubro SIN soportes. Si tiene soportes, hay que desactivarlo. */
export async function eliminarRubro(usuario: UsuarioConRol, rubroId: number, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.configurar");
  const r = await prisma.rubroCajaMenor.findUnique({ where: { id: rubroId }, include: { _count: { select: { soportes: true } } } });
  if (!r) throw new ErrorCajaMenor("El rubro no existe.");
  if (r._count.soportes > 0) throw new ErrorCajaMenor("El rubro tiene soportes: desactívelo en lugar de borrarlo.");
  try {
    await prisma.rubroCajaMenor.delete({ where: { id: rubroId } });
  } catch (e) {
    // Carrera: alguien lo usó entre la verificación y el borrado (FK RESTRICT).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
      throw new ErrorCajaMenor("El rubro tiene soportes: desactívelo en lugar de borrarlo.");
    }
    throw e;
  }
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.rubro.eliminar", entidad: "RubroCajaMenor", entidadId: rubroId, ip,
    valorAnterior: { nombre: r.nombre, cuentaSiesa: r.cuentaSiesa } });
}

/** Parámetros vigentes (plazo, tope, formato del recibo). Lectura libre para usuarios del módulo. */
export async function obtenerConfig(): Promise<ConfigCM> {
  return leerConfig();
}

export async function guardarConfig(usuario: UsuarioConRol, input: ConfigInput, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(configSchema, input);
  const antes = await leerConfig();
  const data = {
    plazoDias: d.plazoDias, topeSoporte: d.topeSoporte, formatoCodigo: d.formatoCodigo, formatoVersion: d.formatoVersion,
    formatoFecha: d.formatoFecha ? fechaDb(d.formatoFecha) : null, actualizadoPorId: usuario.id,
  };
  await prisma.configCajaMenor.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.config.editar", entidad: "ConfigCajaMenor", entidadId: 1, ip, valorAnterior: antes, valorNuevo: d });
}

// ---------------- Titulares ----------------

export async function listarTitulares() {
  return prisma.titularCajaMenor.findMany({
    select: {
      id: true, nombre: true, documento: true, nombreExtracto: true, esTarjetaMadre: true, activo: true,
      usuario: { select: { id: true, nombre: true, email: true, activo: true } },
      _count: { select: { transferencias: true } },
    },
    orderBy: { nombre: "asc" },
  });
}

/** Usuarios activos sin titular vinculado (para el selector al crear/vincular). */
export async function usuariosSinTitular() {
  return prisma.usuario.findMany({
    where: { activo: true, titularCajaMenor: null },
    select: { id: true, nombre: true, email: true, rol: { select: { nombre: true } } },
    orderBy: { nombre: "asc" },
  });
}

async function validarUsuario(usuarioId: number | null) {
  if (usuarioId == null) return;
  const u = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { activo: true } });
  if (!u) throw new ErrorCajaMenor("El usuario no existe.");
}

export async function crearTitular(usuario: UsuarioConRol, input: TitularInput, ip?: string | null): Promise<{ titularId: number }> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(titularSchema, input);
  await validarUsuario(d.usuarioId);
  try {
    const t = await prisma.titularCajaMenor.create({ data: d });
    await auditar({ usuarioId: usuario.id, accion: "cajamenor.titular.crear", entidad: "TitularCajaMenor", entidadId: t.id, ip, valorNuevo: d });
    return { titularId: t.id };
  } catch (e) {
    if (esUnico(e)) throw new ErrorCajaMenor("Ya existe un titular con ese nombre, o el usuario ya está vinculado a otro titular.");
    throw e;
  }
}

/** Edita datos, vincula/desvincula usuario (usuarioId null) o activa/desactiva. */
export async function editarTitular(usuario: UsuarioConRol, titularId: number, input: TitularInput, ip?: string | null): Promise<void> {
  await exigir(usuario, "cajamenor.configurar");
  const d = parsear(titularSchema, input);
  await validarUsuario(d.usuarioId);
  const antes = await prisma.titularCajaMenor.findUnique({ where: { id: titularId } });
  if (!antes) throw new ErrorCajaMenor("El titular no existe.");
  try {
    await prisma.titularCajaMenor.update({ where: { id: titularId }, data: d });
  } catch (e) {
    if (esUnico(e)) throw new ErrorCajaMenor("Ya existe un titular con ese nombre, o el usuario ya está vinculado a otro titular.");
    throw e;
  }
  await auditar({ usuarioId: usuario.id, accion: "cajamenor.titular.editar", entidad: "TitularCajaMenor", entidadId: titularId, ip,
    valorAnterior: { nombre: antes.nombre, documento: antes.documento, usuarioId: antes.usuarioId, activo: antes.activo, esTarjetaMadre: antes.esTarjetaMadre },
    valorNuevo: d });
}
