// ==========================================================
// Endpoint para el cron diario de recordatorios de pago.
// Protegido con CRON_SECRET (header x-cron-secret o ?secret=).
// Configura un cron diario en Railway que haga GET a esta ruta.
// ==========================================================
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { ejecutarRecordatorios } from "@/lib/notificaciones/recordatorios";
import { ejecutarAvisosCajaMenor } from "@/lib/notificaciones/caja-menor";

export const dynamic = "force-dynamic";

async function handler(req: Request) {
  const url = new URL(req.url);
  const secret = url.searchParams.get("secret") ?? req.headers.get("x-cron-secret");
  if (!env.CRON_SECRET || secret !== env.CRON_SECRET) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const resultado = await ejecutarRecordatorios();
  // Caja menor: avisos programados (por vencer, vencida, corte semanal). Un fallo aquí no tumba los recordatorios.
  let cajaMenor: unknown;
  try {
    cajaMenor = await ejecutarAvisosCajaMenor();
  } catch (e) {
    console.error("cron caja-menor:", e);
    cajaMenor = { error: e instanceof Error ? e.message.slice(0, 200) : "error" };
  }
  return NextResponse.json({ ok: true, ...resultado, cajaMenor });
}

export const GET = handler;
export const POST = handler;
