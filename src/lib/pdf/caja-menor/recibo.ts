// ==========================================================
// PDF del recibo de caja menor digital (carta vertical).
// Se arma desde `datosPdfRecibo` (que ya validó el acceso). Página 1: el recibo;
// página 2 (solo si hay foto de apoyo): el anexo. La marca de agua viene de
// `marcaAgua` (anulado > rechazado > pendiente de aprobación).
// ==========================================================
import "server-only";
import { PDFDocument, type PDFPage } from "pdf-lib";
import { formatFechaHora } from "@/lib/format";
import type { DatosPdfRecibo } from "@/lib/negocio/caja-menor";
import {
  AZUL, AZUL_CLARO, CARTA, GRIS, LINEA, ROJO, TINTA, ajustar, cargarLogo, crearFuentes, dibujarEncabezado, envolver,
  fechaIsoCorta, incrustarImagen, marcaDeAgua, pesosPdf, recortar, texto, textoDerecha, type Fuentes,
} from "./encabezado";

const M = 40;

export async function pdfRecibo(d: DatosPdfRecibo): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Recibo de caja menor ${d.consecutivo}`);
  pdf.setProducer("BioSteel");
  pdf.setCreator("BioSteel");
  const f = await crearFuentes(pdf);
  const logo = await cargarLogo(pdf);
  const { W, H } = CARTA;
  const ancho = W - 2 * M;

  let page: PDFPage = pdf.addPage([W, H]);
  let y = dibujarEncabezado(page, f, logo, d.encabezado, "Recibo de caja menor", M, H - M);
  const paginas: PDFPage[] = [page];

  // Barra: consecutivo y estado
  y -= 26;
  texto(page, `No. ${d.consecutivo}`, M, y, { size: 16, font: f.negrita, color: AZUL });
  textoDerecha(page, pesosPdf(d.valor), W - M, y, { size: 16, font: f.negrita });
  y -= 8;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.5, color: AZUL });
  y -= 20;

  // Campos
  const campo = (etiqueta: string, valor: string, x: number, yy: number, w: number, o: { negrita?: boolean; size?: number } = {}): number => {
    texto(page, etiqueta.toUpperCase(), x, yy, { size: 7.5, font: f.negrita, color: GRIS });
    const lineas = envolver(valor || "-", o.negrita ? f.negrita : f.normal, o.size ?? 10.5, w);
    lineas.forEach((l, i) => texto(page, l, x, yy - 13 - i * 13, { size: o.size ?? 10.5, font: o.negrita ? f.negrita : f.normal }));
    return 13 + lineas.length * 13 + 8; // alto consumido
  };
  const mitad = (ancho - 20) / 2;

  let h = Math.max(campo("Ciudad", d.ciudad, M, y, mitad), campo("Fecha", fechaIsoCorta(d.fecha), M + mitad + 20, y, mitad));
  y -= h;
  y -= campo("Pagado a", d.pagadoA, M, y, ancho, { negrita: true, size: 12 });
  h = Math.max(campo("Identificación", `${d.tipoId} ${d.numeroId}`, M, y, mitad), campo("Rubro", `${d.rubro.nombre}${d.rubro.cuentaSiesa ? ` (${d.rubro.cuentaSiesa})` : ""}`, M + mitad + 20, y, mitad));
  y -= h;
  y -= campo("Concepto", d.concepto, M, y, ancho);

  // Valor y valor en letras (recuadro)
  const letras = envolver(d.valorLetras, f.negrita, 10.5, ancho - 24);
  const altoV = 30 + letras.length * 13 + 6;
  page.drawRectangle({ x: M, y: y - altoV + 8, width: ancho, height: altoV, color: AZUL_CLARO, borderColor: LINEA, borderWidth: 0.5 });
  texto(page, "VALOR", M + 12, y - 6, { size: 7.5, font: f.negrita, color: GRIS });
  textoDerecha(page, pesosPdf(d.valor), W - M - 12, y - 8, { size: 14, font: f.negrita });
  texto(page, "VALOR EN LETRAS", M + 12, y - 24, { size: 7.5, font: f.negrita, color: GRIS });
  letras.forEach((l, i) => texto(page, l, M + 12, y - 37 - i * 13, { size: 10.5, font: f.negrita }));
  y -= altoV + 10;

  // Transferencias
  texto(page, "TRANSFERENCIA(S) ASOCIADA(S)", M, y, { size: 7.5, font: f.negrita, color: GRIS });
  y -= 14;
  if (d.transferencias.length === 0) {
    texto(page, "-", M, y, { font: f.normal });
    y -= 14;
  }
  for (const t of d.transferencias) {
    texto(page, `${t.consecutivo}  -  ${fechaIsoCorta(t.fecha)}`, M, y, { size: 10, font: f.normal });
    textoDerecha(page, pesosPdf(t.valorAplicado), W - M, y, { size: 10, font: f.normal });
    y -= 13;
  }
  y -= 4;

  if (d.sobreTope && d.justificacion) {
    const lj = envolver(d.justificacion, f.normal, 9.5, ancho);
    texto(page, "JUSTIFICACIÓN (SUPERA EL TOPE POR GASTO)", M, y, { size: 7.5, font: f.negrita, color: GRIS });
    lj.slice(0, 6).forEach((l, i) => texto(page, l, M, y - 13 - i * 12, { size: 9.5, font: f.normal }));
    y -= 13 + Math.min(lj.length, 6) * 12 + 6;
  }

  // Firma
  const cajaH = 84;
  y -= 6;
  texto(page, "FIRMA DE QUIEN RECIBE", M, y, { size: 7.5, font: f.negrita, color: GRIS });
  y -= 6;
  const cajaW = 250;
  page.drawRectangle({ x: M, y: y - cajaH, width: cajaW, height: cajaH, borderColor: LINEA, borderWidth: 0.8 });
  let notaFirma: string | null = null;
  if (d.firma) {
    const img = await incrustarImagen(pdf, d.firma.mime, d.firma.contenido);
    if (img) {
      const s = ajustar(img.width, img.height, cajaW - 12, cajaH - 10, 2);
      page.drawImage(img, { x: M + (cajaW - s.w) / 2, y: y - cajaH + (cajaH - s.h) / 2, width: s.w, height: s.h });
    } else notaFirma = "(la imagen de la firma no se pudo incrustar)";
  } else notaFirma = "(sin firma)";
  if (notaFirma) texto(page, notaFirma, M + 8, y - cajaH / 2, { size: 9, font: f.normal, color: ROJO });
  const xr = M + cajaW + 18;
  const wr = W - M - xr;
  texto(page, recortar(d.pagadoA, f.negrita, 10, wr), xr, y - 16, { size: 10, font: f.negrita });
  texto(page, `${d.tipoId} ${d.numeroId}`, xr, y - 30, { size: 9.5, font: f.normal });
  if (d.firmoColaborador) {
    envolver(`Firmó el colaborador ${d.titular}: no había a quién pedir la firma de quien recibió el pago.`, f.normal, 9, wr)
      .forEach((l, i) => texto(page, l, xr, y - 48 - i * 11, { size: 9, font: f.normal, color: ROJO }));
  }
  y -= cajaH + 18;

  // Registro y aprobaciones
  const filas: [string, string][] = [
    ["Registro", `${d.registro.nombre} - ${formatFechaHora(d.registro.en)}`],
    ["Contabilidad", d.aprobaciones.contabilidad ? `Aprobado por ${d.aprobaciones.contabilidad.nombre} - ${formatFechaHora(d.aprobaciones.contabilidad.en)}` : "Pendiente de aprobación"],
  ];
  if (d.aprobaciones.requiereGerencia) {
    filas.push(["Gerencia", d.aprobaciones.gerencia ? `Aprobado por ${d.aprobaciones.gerencia.nombre} - ${formatFechaHora(d.aprobaciones.gerencia.en)}` : "Pendiente de aprobación (supera el tope)"]);
  }
  if (d.rechazo) filas.push(["Rechazo", `${d.rechazo.nombre} - ${formatFechaHora(d.rechazo.en)}: ${d.rechazo.motivo}`]);
  if (d.anulacion) filas.push(["Anulación", `${d.anulacion.nombre} - ${formatFechaHora(d.anulacion.en)}: ${d.anulacion.motivo}`]);
  if (d.relacion) filas.push(["Relación", d.relacion]);
  texto(page, "REGISTRO Y APROBACIONES", M, y, { size: 7.5, font: f.negrita, color: GRIS });
  y -= 7;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINEA });
  y -= 17;
  for (const [k, v] of filas) {
    const ls = envolver(v, f.normal, 9.5, ancho - 100);
    texto(page, k, M, y, { size: 9.5, font: f.negrita, color: k === "Rechazo" || k === "Anulación" ? ROJO : TINTA });
    ls.forEach((l, i) => texto(page, l, M + 100, y - i * 12, { size: 9.5, font: f.normal }));
    y -= ls.length * 12 + 6;
    page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.3, color: LINEA });
  }

  // Pie
  texto(page, `Generado desde la plataforma BioSteel - ${formatFechaHora(new Date())}`, M, 24, { size: 7.5, font: f.normal, color: GRIS });
  textoDerecha(page, d.consecutivo, W - M, 24, { size: 7.5, font: f.negrita, color: GRIS });

  // Anexo: foto de apoyo
  if (d.fotoApoyo) {
    page = pdf.addPage([W, H]);
    paginas.push(page);
    let ya = dibujarEncabezado(page, f, logo, d.encabezado, "Recibo de caja menor", M, H - M);
    ya -= 24;
    texto(page, `Anexo · Foto de apoyo del recibo ${d.consecutivo}`, M, ya, { size: 11, font: f.negrita, color: AZUL });
    ya -= 14;
    const img = await incrustarImagen(pdf, d.fotoApoyo.mime, d.fotoApoyo.contenido);
    if (img) {
      const s = ajustar(img.width, img.height, ancho, ya - 50, 1);
      page.drawImage(img, { x: M + (ancho - s.w) / 2, y: ya - s.h, width: s.w, height: s.h });
    } else {
      envolver(
        d.fotoApoyo.mime === "image/webp"
          ? "La foto de apoyo está en formato WEBP y no se puede incluir en el PDF. Puede verla en la plataforma, en el detalle del recibo."
          : "La foto de apoyo no se pudo incluir en el PDF. Puede verla en la plataforma, en el detalle del recibo.",
        f.normal, 10, ancho,
      ).forEach((l, i) => texto(page, l, M, ya - 14 - i * 13, { size: 10, font: f.normal, color: ROJO }));
    }
    texto(page, `Generado desde la plataforma BioSteel - ${formatFechaHora(new Date())}`, M, 24, { size: 7.5, font: f.normal, color: GRIS });
  }

  if (d.marcaAgua) for (const p of paginas) marcaDeAgua(p, d.marcaAgua, (f as Fuentes).negrita);
  return pdf.save();
}
