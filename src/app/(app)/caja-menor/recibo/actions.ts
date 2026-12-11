"use server";
// ==========================================================
// Server action del recibo de caja menor digital. No reimplementa reglas: lee el
// FormData, llama a crearRecibo (que valida permisos, saldos, tope, firma) y
// devuelve { ok, error }. El titular sale siempre de la sesión.
// ==========================================================
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUsuario } from "@/server/auth-context";
import { ErrorCajaMenor, CIUDADES_RECIBO, crearRecibo, validarArchivo, type ReciboInput } from "@/lib/negocio/caja-menor";
import { dispararAvisosCajaMenor } from "@/lib/notificaciones/caja-menor";
import type { EstadoAccion } from "../tipos";

const s = (fd: FormData, k: string): string => String(fd.get(k) ?? "").trim();

async function ipActual(): Promise<string | null> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null)?.trim() || null;
}

/** Crea el recibo (con su soporte EN_REVISION) y va a su detalle. */
export async function crearReciboAction(_prev: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const u = await requireUsuario();
  const ip = await ipActual();
  let destino: string;
  try {
    let aplicaciones: unknown;
    try { aplicaciones = JSON.parse(s(fd, "aplicaciones") || "[]"); } catch { throw new ErrorCajaMenor("El reparto entre transferencias es inválido."); }
    const ciudadElegida = s(fd, "ciudad");
    const ciudad = ciudadElegida === "__otra" ? s(fd, "ciudadOtra") : ciudadElegida;
    if (ciudadElegida !== "__otra" && !(CIUDADES_RECIBO as readonly string[]).includes(ciudad)) throw new ErrorCajaMenor("Elija la ciudad.");
    const input = {
      ciudad, fecha: s(fd, "fecha"), pagadoA: s(fd, "pagadoA"), tipoId: s(fd, "tipoId"), numeroId: s(fd, "numeroId"),
      concepto: s(fd, "concepto"), rubroId: s(fd, "rubroId"), valor: s(fd, "valor"), justificacion: s(fd, "justificacion"),
      firmoColaborador: fd.get("firmoColaborador") === "on", aplicaciones, fondoId: s(fd, "fondoId"),
    } as unknown as ReciboInput;
    const firma = s(fd, "firma");
    if (!firma) throw new ErrorCajaMenor("Falta la firma de quien recibe.");
    const foto = await validarArchivo(fd.get("foto"));
    const r = await crearRecibo(u, input, firma, foto, ip);
    destino = `/caja-menor/recibos/${r.reciboId}?ok=creado${r.sobreTope ? "&tope=1" : ""}${r.avisos.length ? "&dup=1" : ""}`;
  } catch (e) {
    if (e instanceof ErrorCajaMenor) return { ok: false, error: e.message };
    console.error("caja-menor recibo crear:", e);
    return { ok: false, error: "Ocurrió un error inesperado. Intente de nuevo; si persiste, avise a soporte." };
  }
  dispararAvisosCajaMenor(); // fire-and-forget: el recibo ya quedó guardado
  revalidatePath("/caja-menor", "layout");
  redirect(destino);
}
