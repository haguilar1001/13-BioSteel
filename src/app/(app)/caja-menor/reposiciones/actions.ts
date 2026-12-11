"use server";
// Server actions de las reposiciones de fondos fijos. Leen el FormData y llaman a la capa de negocio
// (que valida permisos, "nadie aprueba lo propio" y estados); devuelven { ok, error } con el mensaje
// de ErrorCajaMenor. Tras lo que encola avisos se dispara el envío (fire-and-forget).
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUsuario } from "@/server/auth-context";
import {
  ErrorCajaMenor, anularReposicion, aprobarReposicion, pagarReposicion, rechazarReposicion, solicitarReposicion, validarArchivo,
  type PagoReposicionInput,
} from "@/lib/negocio/caja-menor";
import { dispararAvisosCajaMenor } from "@/lib/notificaciones/caja-menor";
import type { EstadoAccion } from "../tipos";

const s = (fd: FormData, k: string): string => String(fd.get(k) ?? "").trim();
const idDe = (fd: FormData, k: string): number => {
  const n = Number(s(fd, k));
  if (!Number.isInteger(n) || n <= 0) throw new ErrorCajaMenor("La reposición no existe.");
  return n;
};

async function ipActual(): Promise<string | null> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null)?.trim() || null;
}

function mensajeError(e: unknown): EstadoAccion {
  if (e instanceof ErrorCajaMenor) return { ok: false, error: e.message };
  console.error("caja-menor reposiciones action:", e);
  return { ok: false, error: "Ocurrió un error inesperado. Intente de nuevo; si persiste, avise a soporte." };
}

/** Solicita la reposición con los gastos marcados y va a su detalle. */
export async function solicitarReposicionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  const ip = await ipActual();
  let destino: string;
  try {
    const fondoId = Number(s(fd, "fondoId"));
    const soporteIds = fd.getAll("soporteId").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
    // Sin ninguno marcado el negocio tomaría "todos": aquí es un error del formulario.
    if (soporteIds.length === 0) throw new ErrorCajaMenor("Marque al menos un gasto para la reposición.");
    const r = await solicitarReposicion(u, { fondoId, soporteIds, observacion: s(fd, "observacion") }, ip);
    destino = `/caja-menor/reposiciones/${r.reposicionId}?ok=solicitada`;
  } catch (e) {
    return mensajeError(e);
  }
  dispararAvisosCajaMenor();
  revalidatePath("/caja-menor", "layout");
  redirect(destino);
}

export async function aprobarReposicionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  try {
    await aprobarReposicion(u, idDe(fd, "reposicionId"), await ipActual());
  } catch (e) {
    return mensajeError(e);
  }
  dispararAvisosCajaMenor();
  revalidatePath("/caja-menor", "layout");
  return { ok: true, mensaje: "Reposición aprobada: queda pendiente de pago." };
}

export async function rechazarReposicionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  try {
    await rechazarReposicion(u, idDe(fd, "reposicionId"), s(fd, "motivo"), await ipActual());
  } catch (e) {
    return mensajeError(e);
  }
  dispararAvisosCajaMenor();
  revalidatePath("/caja-menor", "layout");
  return { ok: true, mensaje: "Reposición rechazada; sus gastos quedaron libres." };
}

export async function anularReposicionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  try {
    await anularReposicion(u, idDe(fd, "reposicionId"), s(fd, "motivo"), await ipActual());
  } catch (e) {
    return mensajeError(e);
  }
  revalidatePath("/caja-menor", "layout");
  return { ok: true, mensaje: "Reposición anulada; sus gastos quedaron libres." };
}

export async function pagarReposicionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  try {
    const input = { fechaPago: s(fd, "fechaPago"), valor: s(fd, "valor"), refPago: s(fd, "refPago"), origenPago: s(fd, "origenPago") || "CUENTA_BANCARIA" } as unknown as PagoReposicionInput;
    const r = await pagarReposicion(u, idDe(fd, "reposicionId"), input, await validarArchivo(fd.get("comprobante")), await ipActual());
    dispararAvisosCajaMenor();
    revalidatePath("/caja-menor", "layout");
    return { ok: true, mensaje: `Pago registrado. Disponible del fondo: $ ${r.disponibleFondo.toLocaleString("es-CO")}.` };
  } catch (e) {
    return mensajeError(e);
  }
}
