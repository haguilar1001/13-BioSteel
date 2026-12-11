"use server";
// Server actions de las relaciones de legalización. Leen el FormData y llaman a la capa de negocio
// (que valida permisos y reglas); devuelven { ok, error } con el mensaje de ErrorCajaMenor.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUsuario } from "@/server/auth-context";
import { ErrorCajaMenor, anularRelacion, crearRelacion } from "@/lib/negocio/caja-menor";
import type { EstadoAccion } from "../tipos";

const s = (fd: FormData, k: string): string => String(fd.get(k) ?? "").trim();

async function ipActual(): Promise<string | null> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null)?.trim() || null;
}

function mensajeError(e: unknown): EstadoAccion {
  if (e instanceof ErrorCajaMenor) return { ok: false, error: e.message };
  console.error("caja-menor relaciones action:", e);
  return { ok: false, error: "Ocurrió un error inesperado. Intente de nuevo; si persiste, avise a soporte." };
}

/** Crea la relación con los soportes marcados y lleva a su detalle. */
export async function crearRelacionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  const ip = await ipActual();
  const soporteIds = fd.getAll("soporteId").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  let relacionId: number;
  try {
    const r = await crearRelacion(u, { desde: s(fd, "desde"), hasta: s(fd, "hasta"), soporteIds, observacion: s(fd, "observacion") }, ip);
    relacionId = r.relacionId;
  } catch (e) {
    return mensajeError(e);
  }
  revalidatePath("/caja-menor", "layout");
  redirect(`/caja-menor/relaciones/${relacionId}?ok=creada`);
}

/** Anula la relación con su motivo (libera los soportes). */
export async function anularRelacionAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  const ip = await ipActual();
  const id = Number(s(fd, "relacionId"));
  try {
    if (!Number.isInteger(id) || id <= 0) throw new ErrorCajaMenor("La relación no existe.");
    await anularRelacion(u, id, s(fd, "motivo"), ip);
  } catch (e) {
    return mensajeError(e);
  }
  revalidatePath("/caja-menor", "layout");
  return { ok: true, mensaje: "Relación anulada; sus soportes quedaron libres." };
}
