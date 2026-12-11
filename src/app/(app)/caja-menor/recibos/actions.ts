"use server";
// Anular un recibo de caja menor (motivo obligatorio). Las reglas (quién, en qué estado)
// las valida anularRecibo; aquí solo se lee el formulario y se devuelve el mensaje.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireUsuario } from "@/server/auth-context";
import { ErrorCajaMenor, anularRecibo } from "@/lib/negocio/caja-menor";
import type { EstadoAccion } from "../tipos";

export async function anularReciboAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null)?.trim() || null;
  try {
    await anularRecibo(u, Number(String(fd.get("reciboId") ?? "")) || 0, String(fd.get("motivo") ?? "").trim(), ip);
  } catch (e) {
    if (e instanceof ErrorCajaMenor) return { ok: false, error: e.message };
    console.error("caja-menor recibo anular:", e);
    return { ok: false, error: "Ocurrió un error inesperado. Intente de nuevo; si persiste, avise a soporte." };
  }
  revalidatePath("/caja-menor", "layout");
  return { ok: true, mensaje: "Recibo anulado. Conserva su número con estado Anulado." };
}
