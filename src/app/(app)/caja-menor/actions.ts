"use server";
// ==========================================================
// Server actions de caja menor. No reimplementan reglas: leen el FormData,
// llaman a la capa de negocio (que valida permisos y propiedad) y devuelven
// { ok, error } con el mensaje de ErrorCajaMenor. El titular sale siempre de
// la sesión (la capa de negocio), nunca del formulario.
// ==========================================================
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUsuario } from "@/server/auth-context";
import type { UsuarioConRol } from "@/lib/auth/session";
import {
  ErrorCajaMenor, accesoCajaMenor, aprobarSoporte, buscarPosibleDuplicado, conciliarReintegro, crearRubro, crearSoporte, crearTitular,
  crearFondo, editarFondo, editarRubro, editarSoporte, editarTitular, editarTransferencia, eliminarReintegro, eliminarRubro, eliminarSoporte, guardarConfig,
  rechazarSoporte, registrarReintegro, registrarSaldoInicial, registrarTransferencia, reversarSoporte, validarArchivo,
  type ConfigInput, type FondoInput, type ReintegroInput, type RolRevision, type RubroInput, type SaldoInicialInput, type SoporteInput,
  type TitularInput, type TransferenciaInput,
} from "@/lib/negocio/caja-menor";
import { dispararAvisosCajaMenor } from "@/lib/notificaciones/caja-menor";
import type { EstadoAccion } from "./tipos";

type Resultado = { mensaje?: string; redirigir?: string } | void;

const s = (fd: FormData, k: string): string => String(fd.get(k) ?? "").trim();
const check = (fd: FormData, k: string): boolean => fd.get(k) === "on";

async function ipActual(): Promise<string | null> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null)?.trim() || null;
}

/**
 * Corre la acción con el usuario de sesión. Los ErrorCajaMenor se devuelven al formulario;
 * cualquier otro error se registra y se muestra un mensaje genérico. La redirección va FUERA
 * del try (redirect() lanza una excepción especial de Next).
 */
async function correr(fn: (u: UsuarioConRol, ip: string | null) => Promise<Resultado>): Promise<EstadoAccion> {
  const u = await requireUsuario();
  const ip = await ipActual();
  let r: Resultado;
  try {
    r = await fn(u, ip);
  } catch (e) {
    if (e instanceof ErrorCajaMenor) return { ok: false, error: e.message };
    console.error("caja-menor action:", e);
    return { ok: false, error: "Ocurrió un error inesperado. Intente de nuevo; si persiste, avise a soporte." };
  }
  revalidatePath("/caja-menor", "layout");
  if (r && r.redirigir) redirect(r.redirigir);
  return { ok: true, mensaje: r && r.mensaje ? r.mensaje : undefined };
}

function rolRevision(fd: FormData): RolRevision {
  const v = s(fd, "como");
  if (v !== "CONTABILIDAD" && v !== "GERENCIA") throw new ErrorCajaMenor("Rol de revisión inválido.");
  return v;
}

// ---------------- Soportes (colaborador) ----------------

/** Crea o edita (si viene soporteId) un soporte EN_REVISION propio. */
export async function guardarSoporteAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    let aplicaciones: unknown;
    try { aplicaciones = JSON.parse(s(fd, "aplicaciones") || "[]"); } catch { throw new ErrorCajaMenor("El reparto entre transferencias es inválido."); }
    const input = {
      tipo: s(fd, "tipo"), rubroId: s(fd, "rubroId"), fechaGasto: s(fd, "fechaGasto"), valor: s(fd, "valor"),
      tercero: s(fd, "tercero"), terceroDoc: s(fd, "terceroDoc"), detalle: s(fd, "detalle"),
      numero: s(fd, "numero"), cufe: s(fd, "cufe"), justificacion: s(fd, "justificacion"), aplicaciones,
      fondoId: s(fd, "fondoId"), // vacío = anticipos (el esquema lo trata como ausente)
    } as unknown as SoporteInput;
    const archivo = await validarArchivo(fd.get("archivo"));
    const soporteId = Number(s(fd, "soporteId")) || 0;
    const r = soporteId > 0
      ? await editarSoporte(u, soporteId, input, archivo ?? undefined, ip)
      : await crearSoporte(u, input, archivo, ip);
    dispararAvisosCajaMenor(); // aviso a Gerencia (sobre el tope) y de umbral del fondo (ya encolados en la transacción)
    const dup = r.avisos.some((x) => !x.startsWith("El fondo principal queda en negativo"));
    const negativo = r.avisos.some((x) => x.startsWith("El fondo principal queda en negativo"));
    return { redirigir: `/caja-menor?ok=${soporteId > 0 ? "soporte-editado" : "soporte"}${dup ? "&dup=1" : ""}${negativo ? "&neg=1" : ""}${r.sobreTope ? "&tope=1" : ""}` };
  });
}

export async function eliminarSoporteAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    await eliminarSoporte(u, Number(s(fd, "soporteId")) || 0, ip);
    return { redirigir: "/caja-menor?ok=soporte-eliminado" };
  });
}

/** Aviso de posible duplicado (NIT + número) mientras el colaborador llena el formulario. No bloquea. */
export async function avisoDuplicadoAction(terceroDoc: string, numero: string, excluirSoporteId?: number): Promise<string | null> {
  const u = await requireUsuario();
  if (!(await accesoCajaMenor(u)).propia) return null;
  try {
    const d = await buscarPosibleDuplicado(String(terceroDoc ?? ""), String(numero ?? ""), excluirSoporteId && excluirSoporteId > 0 ? excluirSoporteId : undefined);
    return d ? "Posible duplicado: ya hay un soporte registrado con este NIT y número. Puede continuar; Contabilidad lo verificará." : null;
  } catch (e) {
    console.error("caja-menor duplicado:", e);
    return null;
  }
}

// ---------------- Reintegros ----------------

/** El titular de sesión registra un reintegro propio. */
export async function reintegroPropioAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const input = { transferenciaId: s(fd, "transferenciaId"), fecha: s(fd, "fecha"), valor: s(fd, "valor"), referencia: s(fd, "referencia") } as unknown as ReintegroInput;
    await registrarReintegro(u, input, await validarArchivo(fd.get("comprobante")), ip);
    return { redirigir: "/caja-menor?ok=reintegro" };
  });
}

/** Contabilidad registra un reintegro a nombre de un titular. `destino` = "titularId:transferenciaId". */
export async function reintegroGestionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const [titularId, transferenciaId] = s(fd, "destino").split(":");
    const input = { titularId, transferenciaId, fecha: s(fd, "fecha"), valor: s(fd, "valor"), referencia: s(fd, "referencia") } as unknown as ReintegroInput;
    if (!titularId || !transferenciaId) throw new ErrorCajaMenor("Elija la transferencia a la que se abona el reintegro.");
    await registrarReintegro(u, input, await validarArchivo(fd.get("comprobante")), ip);
    return { mensaje: "Reintegro registrado." };
  });
}

export async function conciliarReintegroAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    await conciliarReintegro(u, Number(s(fd, "reintegroId")) || 0, s(fd, "conciliado") === "1", ip);
    return { mensaje: "Reintegro actualizado." };
  });
}

export async function eliminarReintegroAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    await eliminarReintegro(u, Number(s(fd, "reintegroId")) || 0, s(fd, "motivo"), ip);
    return { mensaje: "Reintegro eliminado." };
  });
}

// ---------------- Revisión ----------------

export async function aprobarAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const r = await aprobarSoporte(u, Number(s(fd, "soporteId")) || 0, rolRevision(fd), s(fd, "version"), ip);
    return { mensaje: r.estado === "APROBADO" ? "Soporte aprobado." : "Aprobación registrada; falta la otra aprobación (sobre el tope)." };
  });
}

export async function rechazarAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    await rechazarSoporte(u, Number(s(fd, "soporteId")) || 0, s(fd, "motivo"), rolRevision(fd), s(fd, "version"), ip);
    dispararAvisosCajaMenor(); // aviso al colaborador
    return { mensaje: "Soporte rechazado." };
  });
}

export async function reversarAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    await reversarSoporte(u, Number(s(fd, "soporteId")) || 0, s(fd, "motivo"), ip);
    return { mensaje: "Soporte reversado: vuelve a revisión." };
  });
}

// ---------------- Registro manual (Contabilidad) ----------------

function datosTransferencia(fd: FormData): TransferenciaInput {
  return { titularId: s(fd, "titularId"), fecha: s(fd, "fecha"), valor: s(fd, "valor"), refBink: s(fd, "refBink"), concepto: s(fd, "concepto") } as unknown as TransferenciaInput;
}

export async function registrarTransferenciaAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const r = await registrarTransferencia(u, datosTransferencia(fd), await validarArchivo(fd.get("comprobante")), ip);
    dispararAvisosCajaMenor(); // aviso al colaborador
    return { mensaje: `Transferencia ${r.consecutivo} registrada.${r.avisos.length ? " " + r.avisos.join(" ") : ""}` };
  });
}

export async function editarTransferenciaAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const archivo = await validarArchivo(fd.get("comprobante"));
    await editarTransferencia(u, Number(s(fd, "transferenciaId")) || 0, datosTransferencia(fd), archivo ?? undefined, ip);
    return { redirigir: "/caja-menor/registro?ok=editada" };
  });
}

export async function saldoInicialAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const input = { titularId: s(fd, "titularId"), valor: s(fd, "valor"), fecha: s(fd, "fecha") || undefined, concepto: s(fd, "concepto") || undefined } as unknown as SaldoInicialInput;
    const r = await registrarSaldoInicial(u, input, ip);
    return { mensaje: `Saldo inicial registrado como ${r.consecutivo}.` };
  });
}

// ---------------- Configuración ----------------

function datosRubro(fd: FormData): RubroInput {
  return { nombre: s(fd, "nombre"), cuentaSiesa: s(fd, "cuentaSiesa"), orden: s(fd, "orden") || "0", activo: check(fd, "activo") } as unknown as RubroInput;
}

export async function crearRubroAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await crearRubro(u, datosRubro(fd), ip); return { mensaje: "Rubro creado." }; });
}

export async function editarRubroAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await editarRubro(u, Number(s(fd, "rubroId")) || 0, datosRubro(fd), ip); return { mensaje: "Rubro guardado." }; });
}

export async function eliminarRubroAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await eliminarRubro(u, Number(s(fd, "rubroId")) || 0, ip); return { mensaje: "Rubro eliminado." }; });
}

export async function guardarConfigAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => {
    const input = {
      plazoDias: s(fd, "plazoDias"), topeSoporte: s(fd, "topeSoporte"), formatoCodigo: s(fd, "formatoCodigo"),
      formatoVersion: s(fd, "formatoVersion") || "1", formatoFecha: s(fd, "formatoFecha"),
    } as unknown as ConfigInput;
    await guardarConfig(u, input, ip);
    return { mensaje: "Parámetros guardados." };
  });
}

function datosTitular(fd: FormData): TitularInput {
  return {
    nombre: s(fd, "nombre"), documento: s(fd, "documento"), nombreExtracto: s(fd, "nombreExtracto"), usuarioId: s(fd, "usuarioId"),
    esTarjetaMadre: check(fd, "esTarjetaMadre"), activo: check(fd, "activo"),
  } as unknown as TitularInput;
}

export async function crearTitularAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await crearTitular(u, datosTitular(fd), ip); return { mensaje: "Titular creado." }; });
}

export async function editarTitularAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await editarTitular(u, Number(s(fd, "titularId")) || 0, datosTitular(fd), ip); return { mensaje: "Titular guardado." }; });
}

// ---------------- Fondos fijos (Contabilidad) ----------------

function datosFondo(fd: FormData): FondoInput {
  return {
    nombre: s(fd, "nombre"), ciudad: s(fd, "ciudad"), titularId: s(fd, "titularId"), monto: s(fd, "monto"), umbralPct: s(fd, "umbralPct") || "70",
    esPrincipal: check(fd, "esPrincipal"), activo: check(fd, "activo"),
  } as unknown as FondoInput;
}

export async function crearFondoAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await crearFondo(u, datosFondo(fd), ip); return { mensaje: "Fondo creado." }; });
}

export async function editarFondoAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return correr(async (u, ip) => { await editarFondo(u, Number(s(fd, "fondoId")) || 0, datosFondo(fd), ip); return { mensaje: "Fondo guardado." }; });
}
