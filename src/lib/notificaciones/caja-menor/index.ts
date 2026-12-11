// ==========================================================
// Caja menor Bink — envío de avisos por correo.
// Conecta la cola de la capa de negocio (AvisoCajaMenor) con el mailer de la
// app (API HTTP de Brevo; Railway bloquea SMTP):
//   - enviarAvisoCajaMenor: arma el correo del lote y lo envía; LANZA si falla
//     (el lote queda en ERROR y se reintenta, ver MAX_INTENTOS_AVISO).
//   - dispararAvisosCajaMenor: despacho "al momento" tras una acción, sin
//     bloquear la respuesta ni lanzar.
//   - ejecutarAvisosCajaMenor: lo que corre el cron diario (genera los
//     programados y despacha todo).
// Sin correo configurado (ni Brevo ni SMTP) no se intenta enviar: los avisos
// quedan PENDIENTE hasta que se configure, y no se rompe nada.
// ==========================================================
import "server-only";
import { after } from "next/server";
import { env } from "@/lib/env";
import {
  generarAvisosProgramados, procesarAvisosCajaMenor, type EnviarAvisoCajaMenor, type ResultadoAvisos,
} from "@/lib/negocio/caja-menor";
import { correoConfigurado, enviarCorreo } from "../mailer";
import { armarCorreo } from "./plantillas";

export { armarCorreo } from "./plantillas";
export type { CorreoArmado } from "./plantillas";

/** URL pública de la app para los enlaces de los correos. */
function urlBase(): string {
  return env.APP_URL.replace(/\/+$/, "");
}

/** Envía el correo de un lote: `para` en el Para, la copia (Contabilidad en "vencida") en cc, con versión texto. */
export const enviarAvisoCajaMenor: EnviarAvisoCajaMenor = async (lote) => {
  if (!correoConfigurado()) throw new Error("Correo no configurado (define BREVO_API_KEY o SMTP_HOST/USER/PASS).");
  const { asunto, html, texto } = armarCorreo(lote, urlBase());
  const para = [...new Set(lote.destinatarios.para)];
  // Quien ya va en el Para no se repite en cc.
  const cc = [...new Set(lote.destinatarios.cc)].filter((c) => !para.includes(c));
  await enviarCorreo(para, asunto, html, undefined, { ...(cc.length ? { cc } : {}), texto });
};

const sinCorreo = (): ResultadoAvisos | null => {
  if (correoConfigurado()) return null;
  console.warn("caja-menor avisos: correo no configurado; los avisos quedan pendientes.");
  return { hoy: "", generados: 0, reservados: 0, lotes: 0, enviados: 0, omitidos: 0, errores: 0, detalle: [] };
};

/**
 * Cron: genera los avisos programados de hoy (por vencer, vencida, corte
 * semanal) y despacha todo lo pendiente. Idempotente.
 * `configurado: false` = no se intentó nada (queda PENDIENTE).
 */
export async function ejecutarAvisosCajaMenor(): Promise<ResultadoAvisos & { configurado: boolean }> {
  const configurado = correoConfigurado();
  if (!configurado) {
    // Igual se calculan y encolan los programados (la clave única evita duplicados); no se envía.
    const g = await generarAvisosProgramados();
    return { ...sinCorreo()!, generados: g.nuevas, configurado };
  }
  return { ...(await procesarAvisosCajaMenor(enviarAvisoCajaMenor)), configurado };
}

async function despachar(): Promise<void> {
  try {
    if (sinCorreo()) return;
    const r = await procesarAvisosCajaMenor(enviarAvisoCajaMenor, { programados: false });
    if (r.errores > 0) console.error("caja-menor avisos con error:", r.detalle.filter((d) => d.estado === "ERROR"));
  } catch (e) {
    console.error("caja-menor avisos:", e);
  }
}

/**
 * Despacha los avisos pendientes SIN bloquear la respuesta y sin lanzar nunca.
 * Dentro de una petición usa `after` (corre al terminar la respuesta); fuera de
 * una (scripts, pruebas) cae a una promesa suelta con catch.
 */
export function dispararAvisosCajaMenor(): void {
  try {
    after(despachar);
  } catch {
    void despachar();
  }
}
