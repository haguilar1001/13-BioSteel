// ==========================================================
// Caja menor Bink — plantillas de correo (HTML con estilos en línea + texto).
// Funciones PURAS: reciben el lote ya resuelto y la URL base; no tocan red ni
// base de datos. Todo texto de usuario (nombres, conceptos, justificaciones,
// motivos) se escapa. Un correo agrupa todas las unidades del lote.
// ==========================================================
import type {
  DatosCorteSemanal, DatosFondoAviso, DatosReposicionAviso, DatosSoporteAviso, DatosTransferenciaAviso, FilaAvisoReservada, TipoAviso,
} from "@/lib/negocio/caja-menor/avisos-reglas";

export interface LoteParaCorreo {
  tipo: TipoAviso;
  unidades: readonly Pick<FilaAvisoReservada, "datos" | "fecha">[];
  destinatarios: { para: readonly string[]; cc: readonly string[] };
}

export interface CorreoArmado {
  asunto: string;
  html: string;
  texto: string;
}

// ---------------- Utilidades ----------------

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v: unknown): string => String(v ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
export const pesos = (n: number): string => `$ ${nf.format(Math.round(Number(n) || 0))}`;

/** "2026-12-05" -> "05/12/2026" (fecha sola, sin zona horaria). */
export function fechaCorta(s: string): string {
  const [a, m, d] = String(s ?? "").slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}/${a}` : String(s ?? "");
}

const plural = (n: number, uno: string, varios: string): string => (n === 1 ? uno : varios);

/** Une la base y la ruta evitando dobles barras. */
export function enlace(base: string, ruta: string): string {
  return `${base.replace(/\/+$/, "")}${ruta}`;
}

// ---------------- Armazón común ----------------

const COLOR = { azul: "#2A4F98", texto: "#1B2434", gris: "#5B6B82", borde: "#E3E9F1", fondo: "#EFF3F8", rojo: "#B42318", ambar: "#B54708", verde: "#1E7B55" };

interface Pieza {
  titulo: string;
  /** Párrafo de entrada (HTML ya escapado). */
  intro: string;
  /** Bloque central (HTML ya escapado). */
  cuerpo: string;
  boton?: { texto: string; url: string };
  /** Notas al pie (HTML ya escapado). */
  nota?: string;
  acento?: string;
}

function armazon(p: Pieza): string {
  const acento = p.acento ?? COLOR.azul;
  const boton = p.boton
    ? `<p style="margin:22px 0 4px;text-align:center"><a href="${esc(p.boton.url)}" style="display:inline-block;background:${acento};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 28px;border-radius:8px">${esc(p.boton.texto)}</a></p>`
    : "";
  const nota = p.nota ? `<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${COLOR.gris}">${p.nota}</p>` : "";
  return `<div style="background:${COLOR.fondo};padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:auto;background:#ffffff;border:1px solid ${COLOR.borde};border-radius:10px;font-family:Arial,Helvetica,sans-serif;color:${COLOR.texto}">
<tr><td style="background:${acento};padding:18px 24px;border-radius:10px 10px 0 0;color:#ffffff">
<div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;opacity:.85">BioSteel · Caja menor</div>
<div style="font-size:19px;font-weight:bold;margin-top:4px">${esc(p.titulo)}</div></td></tr>
<tr><td style="padding:22px 24px;font-size:14px;line-height:1.55">
<p style="margin:0 0 14px">${p.intro}</p>${p.cuerpo}${boton}${nota}</td></tr>
<tr><td style="padding:12px 24px;border-top:1px solid ${COLOR.borde};font-size:11px;color:${COLOR.gris}">Mensaje automático de la APP Bio Steel. No responda a este correo.</td></tr>
</table></div>`;
}

const TD = `padding:8px 10px;border-bottom:1px solid ${COLOR.borde};font-size:13px;vertical-align:top`;
const TH = `padding:8px 10px;border-bottom:2px solid ${COLOR.borde};font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:${COLOR.gris};text-align:left`;

function tabla(cabeceras: { t: string; der?: boolean }[], filas: string[][]): string {
  const th = cabeceras.map((c) => `<th style="${TH}${c.der ? ";text-align:right" : ""}">${esc(c.t)}</th>`).join("");
  const tr = filas.map((f) => `<tr>${f.map((c, i) => `<td style="${TD}${cabeceras[i]?.der ? ";text-align:right;white-space:nowrap" : ""}">${c}</td>`).join("")}</tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:6px 0"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

/** Pares etiqueta/valor (valores ya escapados). */
function ficha(pares: [string, string][]): string {
  const f = pares.map(([k, v]) => `<tr><td style="padding:6px 10px;font-size:13px;color:${COLOR.gris};white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 10px;font-size:13px;font-weight:bold">${v}</td></tr>`).join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border:1px solid ${COLOR.borde};border-radius:8px;width:100%;margin:6px 0">${f}</table>`;
}

const datosT = (l: LoteParaCorreo): DatosTransferenciaAviso[] => l.unidades.map((u) => u.datos as DatosTransferenciaAviso);
const datosS = (l: LoteParaCorreo): DatosSoporteAviso[] => l.unidades.map((u) => u.datos as DatosSoporteAviso);

// ---------------- Plantillas ----------------

function nuevaTransferencia(l: LoteParaCorreo, base: string): CorreoArmado {
  const ds = datosT(l);
  const total = ds.reduce((s, d) => s + d.valor, 0);
  const uno = ds.length === 1;
  const asunto = uno
    ? `Caja menor: nueva transferencia ${ds[0]!.consecutivo} por ${pesos(ds[0]!.valor)}`
    : `Caja menor: ${ds.length} nuevas transferencias por ${pesos(total)}`;
  const cuerpo = tabla(
    [{ t: "Transferencia" }, { t: "Fecha" }, { t: "Concepto" }, { t: "Valor", der: true }, { t: "Legalizar antes del" }],
    ds.map((d) => [esc(d.consecutivo), fechaCorta(d.fecha), esc(d.concepto), pesos(d.valor), fechaCorta(d.fechaVencimiento)]),
  );
  const url = enlace(base, "/caja-menor/legalizar");
  const html = armazon({
    titulo: uno ? "Nueva transferencia de caja menor" : "Nuevas transferencias de caja menor",
    intro: `Hola <strong>${esc(ds[0]!.titular)}</strong>, se ${plural(ds.length, "registró una transferencia", "registraron transferencias")} a tu nombre. Recuerda legalizarla con los soportes de tus gastos dentro del plazo.`,
    cuerpo, boton: { texto: "Legalizar gastos", url },
  });
  const texto = [
    `Hola ${ds[0]!.titular}, se ${plural(ds.length, "registró una transferencia", "registraron transferencias")} a tu nombre:`,
    ...ds.map((d) => `- ${d.consecutivo} · ${fechaCorta(d.fecha)} · ${d.concepto} · ${pesos(d.valor)} · legalizar antes del ${fechaCorta(d.fechaVencimiento)}`),
    "", `Legalizar: ${url}`,
  ].join("\n");
  return { asunto, html, texto };
}

function vencimiento(l: LoteParaCorreo, base: string, vencida: boolean): CorreoArmado {
  const ds = datosT(l);
  const total = ds.reduce((s, d) => s + d.saldoPorLegalizar, 0);
  const n = ds.length;
  const asunto = vencida
    ? `Caja menor: ${n} ${plural(n, "transferencia vencida", "transferencias vencidas")} sin legalizar (${pesos(total)})`
    : `Caja menor: ${n} ${plural(n, "transferencia por vencer", "transferencias por vencer")} (${pesos(total)} por legalizar)`;
  const estado = (d: DatosTransferenciaAviso): string => {
    const dias = Math.abs(d.diasParaVencer);
    if (vencida) return d.diasParaVencer < 0 ? `Venció hace ${dias} ${plural(dias, "día", "días")}` : "Venció hoy";
    return d.diasParaVencer === 1 ? "Vence mañana" : `Vence en ${d.diasParaVencer} días`;
  };
  const cuerpo = tabla(
    [{ t: "Transferencia" }, { t: "Concepto" }, { t: "Vencimiento" }, { t: "Estado" }, { t: "Por legalizar", der: true }],
    ds.map((d) => [esc(d.consecutivo), esc(d.concepto), fechaCorta(d.fechaVencimiento), `<span style="color:${vencida ? COLOR.rojo : COLOR.ambar};font-weight:bold">${esc(estado(d))}</span>`, pesos(d.saldoPorLegalizar)]),
  );
  const url = enlace(base, "/caja-menor/legalizar");
  const html = armazon({
    titulo: vencida ? "Transferencias vencidas sin legalizar" : "Transferencias por vencer",
    acento: vencida ? COLOR.rojo : COLOR.ambar,
    intro: vencida
      ? `Hola <strong>${esc(ds[0]!.titular)}</strong>, ${plural(n, "la siguiente transferencia superó", "las siguientes transferencias superaron")} el plazo de legalización y aún ${plural(n, "tiene", "tienen")} saldo pendiente. Registra tus soportes o reintegra el saldo a la mayor brevedad.`
      : `Hola <strong>${esc(ds[0]!.titular)}</strong>, ${plural(n, "la siguiente transferencia vence", "las siguientes transferencias vencen")} pronto y aún ${plural(n, "tiene", "tienen")} saldo por legalizar.`,
    cuerpo, boton: { texto: "Legalizar gastos", url },
    nota: vencida ? "Este aviso se envía con copia a Contabilidad." : undefined,
  });
  const texto = [
    vencida
      ? `Hola ${ds[0]!.titular}, ${plural(n, "esta transferencia superó", "estas transferencias superaron")} el plazo de legalización:`
      : `Hola ${ds[0]!.titular}, ${plural(n, "esta transferencia vence", "estas transferencias vencen")} pronto:`,
    ...ds.map((d) => `- ${d.consecutivo} · ${d.concepto} · vence ${fechaCorta(d.fechaVencimiento)} (${estado(d)}) · por legalizar ${pesos(d.saldoPorLegalizar)}`),
    "", `Legalizar: ${url}`, ...(vencida ? ["Con copia a Contabilidad."] : []),
  ].join("\n");
  return { asunto, html, texto };
}

function sobreTope(l: LoteParaCorreo, base: string): CorreoArmado {
  const ds = datosS(l);
  const urlRev = enlace(base, "/caja-menor/revision");
  const urlArchivo = (d: DatosSoporteAviso): string => enlace(base, `/api/caja-menor/archivo/soporte/${d.soporteId}`);
  const asunto = ds.length === 1
    ? `Caja menor: soporte de ${pesos(ds[0]!.valor)} sobre el tope (${ds[0]!.titular})`
    : `Caja menor: ${ds.length} soportes sobre el tope por revisar`;
  const bloques = ds.map((d) => ficha([
    ["Colaborador", esc(d.titular)],
    ["Valor", pesos(d.valor)],
    ["Tipo y fecha", `${esc(d.tipoSoporte)} · ${fechaCorta(d.fechaGasto)}`],
    ["Tercero", esc(d.tercero)],
    ["Rubro", esc(d.rubro)],
    ["Justificación", d.justificacion ? esc(d.justificacion) : "(sin justificación)"],
    ...(d.recibo ? [["Recibo", esc(d.recibo)] as [string, string]] : []),
    ["Imagen del soporte", d.tieneArchivo ? `<a href="${esc(urlArchivo(d))}" style="color:${COLOR.azul}">Ver soporte (requiere iniciar sesión)</a>` : "Sin archivo adjunto"],
  ])).join("");
  const html = armazon({
    titulo: "Soporte sobre el tope: requiere su aprobación",
    acento: COLOR.ambar,
    intro: `${plural(ds.length, "Un soporte supera", "Varios soportes superan")} el tope por soporte y necesita la aprobación de Gerencia además de la de Contabilidad.`,
    cuerpo: bloques, boton: { texto: "Ir a revisión", url: urlRev },
    nota: "La imagen no se adjunta: el enlace exige iniciar sesión con un usuario autorizado.",
  });
  const texto = [
    `${plural(ds.length, "Un soporte supera", "Varios soportes superan")} el tope y requiere aprobación de Gerencia:`,
    ...ds.flatMap((d) => [
      `- ${d.titular} · ${pesos(d.valor)} · ${d.tipoSoporte} ${fechaCorta(d.fechaGasto)} · ${d.tercero} · ${d.rubro}`,
      `  Justificación: ${d.justificacion ?? "(sin justificación)"}`,
      ...(d.tieneArchivo ? [`  Imagen: ${urlArchivo(d)}`] : []),
    ]),
    "", `Revisión: ${urlRev}`,
  ].join("\n");
  return { asunto, html, texto };
}

function soporteRechazado(l: LoteParaCorreo, base: string): CorreoArmado {
  const ds = datosS(l);
  const url = enlace(base, "/caja-menor/legalizar");
  const asunto = ds.length === 1
    ? `Caja menor: soporte de ${pesos(ds[0]!.valor)} rechazado`
    : `Caja menor: ${ds.length} soportes rechazados`;
  const bloques = ds.map((d) => {
    const vuelve = d.transferencias.map((t) => `${esc(t.consecutivo)}: ${pesos(t.valorAplicado)}${t.saldoPorLegalizar != null ? ` (saldo por legalizar ${pesos(t.saldoPorLegalizar)})` : ""}`).join("<br>");
    return ficha([
      ["Soporte", `${esc(d.tipoSoporte)} · ${fechaCorta(d.fechaGasto)} · ${esc(d.tercero)}`],
      ["Valor", pesos(d.valor)],
      ["Motivo del rechazo", d.motivo ? esc(d.motivo) : "(sin motivo registrado)"],
      ["Saldo que vuelve", vuelve || "—"],
    ]);
  }).join("");
  const html = armazon({
    titulo: ds.length === 1 ? "Soporte rechazado" : "Soportes rechazados",
    acento: COLOR.rojo,
    intro: `Hola <strong>${esc(ds[0]!.titular)}</strong>, ${plural(ds.length, "un soporte tuyo fue rechazado", "varios soportes tuyos fueron rechazados")}. El valor vuelve como saldo por legalizar de la transferencia correspondiente: corrige y registra el soporte de nuevo, o reintegra el saldo.`,
    cuerpo: bloques, boton: { texto: "Ir a legalizar", url },
  });
  const texto = [
    `Hola ${ds[0]!.titular}, ${plural(ds.length, "un soporte tuyo fue rechazado", "varios soportes tuyos fueron rechazados")}:`,
    ...ds.flatMap((d) => [
      `- ${d.tipoSoporte} ${fechaCorta(d.fechaGasto)} · ${d.tercero} · ${pesos(d.valor)}`,
      `  Motivo: ${d.motivo ?? "(sin motivo registrado)"}`,
      ...d.transferencias.map((t) => `  Vuelve a ${t.consecutivo}: ${pesos(t.valorAplicado)}${t.saldoPorLegalizar != null ? ` (saldo por legalizar ${pesos(t.saldoPorLegalizar)})` : ""}`),
    ]),
    "", `Legalizar: ${url}`,
  ].join("\n");
  return { asunto, html, texto };
}

function corteSemanal(l: LoteParaCorreo, base: string): CorreoArmado {
  const d = l.unidades[0]!.datos as DatosCorteSemanal;
  const url = enlace(base, "/caja-menor/tablero");
  const asunto = `Caja menor: corte semanal al ${fechaCorta(d.fechaCorte)} · saldo pendiente ${pesos(d.totalPendiente)}`;
  const antig = (f: DatosCorteSemanal["filas"][number]): string =>
    f.masAntigua ? `${esc(f.masAntigua.consecutivo)} · ${f.masAntigua.dias} ${plural(f.masAntigua.dias, "día", "días")}` : "—";
  const cuerpo = d.filas.length === 0
    ? `<p style="margin:0">No hay saldos pendientes por legalizar.</p>`
    : tabla(
      [{ t: "Colaborador" }, { t: "Saldo pendiente", der: true }, { t: "Vencido", der: true }, { t: "Más antigua" }],
      [
        ...d.filas.map((f) => [esc(f.titular), pesos(f.saldoPendiente), f.valorVencido > 0 ? `<span style="color:${COLOR.rojo};font-weight:bold">${pesos(f.valorVencido)}</span>` : pesos(0), antig(f)]),
        [`<strong>Total</strong>`, `<strong>${pesos(d.totalPendiente)}</strong>`, `<strong>${pesos(d.totalVencido)}</strong>`, ""],
      ],
    );
  const html = armazon({
    titulo: "Corte semanal de caja menor",
    intro: `Saldo pendiente por legalizar al <strong>${fechaCorta(d.fechaCorte)}</strong>, ordenado por antigüedad de la transferencia sin legalizar. Incluye lo vencido hace más de unos días, que no genera aviso individual.`,
    cuerpo, boton: { texto: "Abrir el tablero", url },
  });
  const texto = [
    `Corte semanal de caja menor al ${fechaCorta(d.fechaCorte)} (por antigüedad):`,
    ...d.filas.map((f) => `- ${f.titular}: pendiente ${pesos(f.saldoPendiente)}, vencido ${pesos(f.valorVencido)}, más antigua ${f.masAntigua ? `${f.masAntigua.consecutivo} (${f.masAntigua.dias} días)` : "—"}`),
    `Total pendiente ${pesos(d.totalPendiente)} · vencido ${pesos(d.totalVencido)}`,
    "", `Tablero: ${url}`,
  ].join("\n");
  return { asunto, html, texto };
}

// ---------------- Fondos fijos y reposiciones ----------------

const ETIQUETA_ORIGEN: Record<string, string> = { CUENTA_BANCARIA: "Cuenta bancaria de la empresa", TARJETA_MADRE: "Tarjeta madre" };

function fondoUmbral(l: LoteParaCorreo, base: string): CorreoArmado {
  const d = l.unidades[0]!.datos as DatosFondoAviso;
  const agotado = d.semaforo === "AGOTADO";
  const hayParaReponer = d.aprobadoSinReposicion > 0;
  const asunto = agotado
    ? `Caja menor: el fondo ${d.fondo} está agotado (disponible ${pesos(d.disponible)})`
    : `Caja menor: el fondo ${d.fondo} llegó al ${d.pctUsado} % (disponible ${pesos(d.disponible)})`;
  // Con gastos aprobados el siguiente paso es pedir la reposición; si no, mirar el fondo.
  const url = enlace(base, hayParaReponer ? `/caja-menor/reposiciones/nueva?fondo=${d.fondoId}` : `/caja-menor/fondos/${d.fondoId}`);
  const cuerpo = ficha([
    ["Fondo", `${esc(d.fondo)} · ${esc(d.ciudad)}`],
    ["Monto del fondo", pesos(d.monto)],
    ["Gastado sin reponer", `${pesos(d.gastadoNoRepuesto)} (${d.pctUsado} %)`],
    ["Disponible", `<span style="color:${agotado ? COLOR.rojo : COLOR.ambar}">${pesos(d.disponible)}</span>`],
    ["Aprobado, listo para reponer", pesos(d.aprobadoSinReposicion)],
  ]);
  const html = armazon({
    titulo: agotado ? "Fondo de caja menor agotado" : "Fondo de caja menor en aviso",
    acento: agotado ? COLOR.rojo : COLOR.ambar,
    intro: agotado
      ? `Hola <strong>${esc(d.titular)}</strong>, el fondo <strong>${esc(d.fondo)}</strong> se quedó sin disponible. Solicita la reposición de tus gastos aprobados para poder seguir registrando gastos.`
      : `Hola <strong>${esc(d.titular)}</strong>, el fondo <strong>${esc(d.fondo)}</strong> ya usó el ${d.pctUsado} % de su monto (aviso desde el ${d.umbralPct} %). Solicita la reposición para mantener el disponible.`,
    cuerpo, boton: { texto: hayParaReponer ? "Solicitar reposición" : "Ver mi fondo", url },
    nota: hayParaReponer ? "Solo se reponen gastos aprobados por Contabilidad; los que siguen en revisión entran en la siguiente reposición." : "Aún no tienes gastos aprobados para reponer: se reponen cuando Contabilidad los apruebe.",
  });
  const texto = [
    `Hola ${d.titular}, el fondo ${d.fondo} ${agotado ? "se quedó sin disponible" : `ya usó el ${d.pctUsado} % de su monto (aviso desde el ${d.umbralPct} %)`}.`,
    `Monto ${pesos(d.monto)} · gastado sin reponer ${pesos(d.gastadoNoRepuesto)} · disponible ${pesos(d.disponible)} · aprobado listo para reponer ${pesos(d.aprobadoSinReposicion)}.`,
    "", `${hayParaReponer ? "Solicitar reposición" : "Ver el fondo"}: ${url}`,
  ].join("\n");
  return { asunto, html, texto };
}

type TipoReposicion = "REPOSICION_SOLICITADA" | "REPOSICION_APROBADA" | "REPOSICION_PAGADA" | "REPOSICION_RECHAZADA";

function reposicion(l: LoteParaCorreo, base: string, tipo: TipoReposicion): CorreoArmado {
  const d = l.unidades[0]!.datos as DatosReposicionAviso;
  const urlRep = enlace(base, `/caja-menor/reposiciones/${d.reposicionId}`);
  const resumen: [string, string][] = [
    ["Reposición", esc(d.consecutivo)],
    ["Fondo", `${esc(d.fondo)} · ${esc(d.ciudad)}`],
    ["Responsable", esc(d.titular)],
    ["Total", pesos(d.total)],
    ["Gastos incluidos", String(d.nSoportes)],
  ];
  const titulo: Record<TipoReposicion, string> = {
    REPOSICION_SOLICITADA: "Reposición de fondo por aprobar", REPOSICION_APROBADA: "Reposición aprobada",
    REPOSICION_PAGADA: "Reposición pagada", REPOSICION_RECHAZADA: "Reposición rechazada",
  };
  const asunto: Record<TipoReposicion, string> = {
    REPOSICION_SOLICITADA: `Caja menor: reposición ${d.consecutivo} por aprobar (${d.fondo}, ${pesos(d.total)})`,
    REPOSICION_APROBADA: `Caja menor: reposición ${d.consecutivo} aprobada (${d.fondo}, ${pesos(d.total)})`,
    REPOSICION_PAGADA: `Caja menor: reposición ${d.consecutivo} pagada (${d.fondo}, ${pesos(d.total)})`,
    REPOSICION_RECHAZADA: `Caja menor: reposición ${d.consecutivo} rechazada (${d.fondo})`,
  };
  const disponible: [string, string] = ["Disponible del fondo", pesos(d.disponibleFondo)];
  const pares = [...resumen];
  let intro: string;
  let boton: { texto: string; url: string };
  let nota: string | undefined;
  let acento: string | undefined;
  let lineas: string[];

  switch (tipo) {
    case "REPOSICION_SOLICITADA": {
      pares.push(["Solicitada por", esc(d.solicitadaPor ?? "—")]);
      if (d.observacion) pares.push(["Observación", esc(d.observacion)]);
      pares.push(disponible);
      intro = `${esc(d.solicitadaPor ?? "La responsable")} solicitó la reposición <strong>${esc(d.consecutivo)}</strong> del fondo <strong>${esc(d.fondo)}</strong> por ${pesos(d.total)}. Revisa los gastos y apruébala o recházala con un motivo.`;
      boton = { texto: "Revisar reposición", url: urlRep };
      nota = `Nadie aprueba la reposición de su propio fondo ni una que solicitó.${d.esPrincipal ? " Esta reposición la paga la empresa desde su cuenta bancaria." : ""}`;
      lineas = [`${d.solicitadaPor ?? "La responsable"} solicitó la reposición ${d.consecutivo} del fondo ${d.fondo} por ${pesos(d.total)} (${d.nSoportes} gastos).`, ...(d.observacion ? [`Observación: ${d.observacion}`] : [])];
      break;
    }
    case "REPOSICION_APROBADA": {
      pares.push(disponible);
      intro = `Hola <strong>${esc(d.titular)}</strong>, Contabilidad aprobó la reposición <strong>${esc(d.consecutivo)}</strong> del fondo <strong>${esc(d.fondo)}</strong>. Queda pendiente de pago.`;
      boton = { texto: "Ver la reposición", url: urlRep };
      nota = "Recibirás otro aviso cuando se registre el pago; ese día el disponible del fondo se restablece.";
      lineas = [`Hola ${d.titular}, Contabilidad aprobó la reposición ${d.consecutivo} del fondo ${d.fondo} por ${pesos(d.total)}. Queda pendiente de pago.`];
      break;
    }
    case "REPOSICION_PAGADA": {
      if (d.pago) {
        pares.push(["Fecha del pago", fechaCorta(d.pago.fecha)], ["Valor pagado", pesos(d.pago.valor)], ["Origen", esc(ETIQUETA_ORIGEN[d.pago.origen] ?? d.pago.origen)], ["Referencia", esc(d.pago.referencia ?? "—")]);
      }
      pares.push(disponible);
      acento = COLOR.verde;
      intro = `Hola <strong>${esc(d.titular)}</strong>, la reposición <strong>${esc(d.consecutivo)}</strong> del fondo <strong>${esc(d.fondo)}</strong> ya fue pagada${d.pago ? ` el ${fechaCorta(d.pago.fecha)}` : ""}. Tus gastos quedaron repuestos.`;
      boton = { texto: "Ver mi fondo", url: enlace(base, `/caja-menor/fondos/${d.fondoId}`) };
      lineas = [`Hola ${d.titular}, la reposición ${d.consecutivo} del fondo ${d.fondo} fue pagada${d.pago ? ` el ${fechaCorta(d.pago.fecha)} por ${pesos(d.pago.valor)}` : ""}.${d.pago?.referencia ? ` Referencia: ${d.pago.referencia}.` : ""}`];
      break;
    }
    case "REPOSICION_RECHAZADA": {
      pares.push(["Motivo del rechazo", d.motivo ? esc(d.motivo) : "(sin motivo registrado)"], disponible);
      acento = COLOR.rojo;
      intro = `Hola <strong>${esc(d.titular)}</strong>, la reposición <strong>${esc(d.consecutivo)}</strong> del fondo <strong>${esc(d.fondo)}</strong> fue rechazada. Los gastos quedaron libres: corrige lo que haga falta y vuelve a solicitarla.`;
      boton = { texto: "Solicitar de nuevo", url: enlace(base, `/caja-menor/reposiciones/nueva?fondo=${d.fondoId}`) };
      lineas = [`Hola ${d.titular}, la reposición ${d.consecutivo} del fondo ${d.fondo} (${pesos(d.total)}) fue rechazada.`, `Motivo: ${d.motivo ?? "(sin motivo registrado)"}`, "Los gastos quedaron libres para una nueva solicitud."];
      break;
    }
  }
  const html = armazon({ titulo: titulo[tipo], acento, intro, cuerpo: ficha(pares), boton, nota });
  const texto = [...lineas, `Disponible del fondo: ${pesos(d.disponibleFondo)}`, "", `${boton.texto}: ${boton.url}`].join("\n");
  return { asunto: asunto[tipo], html, texto };
}

/** Arma asunto, HTML y texto de un lote. `base` = URL pública de la app (APP_URL). */
export function armarCorreo(lote: LoteParaCorreo, base: string): CorreoArmado {
  switch (lote.tipo) {
    case "NUEVA_TRANSFERENCIA": return nuevaTransferencia(lote, base);
    case "POR_VENCER": return vencimiento(lote, base, false);
    case "VENCIDA": return vencimiento(lote, base, true);
    case "SOBRE_TOPE": return sobreTope(lote, base);
    case "SOPORTE_RECHAZADO": return soporteRechazado(lote, base);
    case "CORTE_SEMANAL": return corteSemanal(lote, base);
    case "FONDO_UMBRAL": return fondoUmbral(lote, base);
    case "REPOSICION_SOLICITADA":
    case "REPOSICION_APROBADA":
    case "REPOSICION_PAGADA":
    case "REPOSICION_RECHAZADA": return reposicion(lote, base, lote.tipo);
  }
}
