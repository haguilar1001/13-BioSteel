// ==========================================================
// PDF de la relación de legalización (RL-AAAA-NNN), un solo archivo:
//   1. Portada: periodo, total, tabla de soportes y totales por rubro con su
//      cuenta de Siesa (paginada si hay muchos soportes).
//   2. Cada soporte adjunto, en el orden de la relación:
//      - recibo digital -> su PDF (pdfRecibo; ya incluye la foto de apoyo);
//      - PDF -> se copian sus páginas;
//      - imagen JPG/PNG -> una página con la imagen ajustada;
//      - WEBP, archivo dañado o cifrado -> una página con la nota.
//   Cada página adjunta lleva un pie "RL-… · Soporte n de N".
// Los bytes se piden con las funciones de negocio (mismo control de acceso que
// las pantallas): por eso `pdfRelacion` recibe también al usuario.
// ==========================================================
import "server-only";
import { PDFDocument, type PDFPage } from "pdf-lib";
import type { UsuarioConRol } from "@/lib/auth/session";
import { formatFechaHora } from "@/lib/format";
import { datosPdfRecibo, obtenerArchivo, type DatosPdfRelacion, type SoporteRelacionVista } from "@/lib/negocio/caja-menor";
import {
  AZUL, AZUL_CLARO, CARTA, GRIS, LINEA, ROJO, ajustar, cargarLogo, crearFuentes, dibujarEncabezado, envolver, fechaIsoCorta,
  incrustarImagen, marcaDeAgua, pesosPdf, recortar, texto, textoDerecha, type Fuentes,
} from "./encabezado";
import { pdfRecibo } from "./recibo";

const M = 36;

export async function pdfRelacion(datos: DatosPdfRelacion, usuario: UsuarioConRol): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const { relacion: r, soportes, porRubro } = datos;
  pdf.setTitle(`Relación de legalización ${r.consecutivo}`);
  pdf.setProducer("BioSteel");
  pdf.setCreator("BioSteel");
  const f = await crearFuentes(pdf);
  const logo = await cargarLogo(pdf);
  const { W, H } = CARTA;
  const ancho = W - 2 * M;

  // ---------------- Portada ----------------
  let page!: PDFPage;
  let y = 0;
  const nueva = (conEncabezado: boolean): void => {
    page = pdf.addPage([W, H]);
    y = H - M;
    if (conEncabezado) {
      y = dibujarEncabezado(page, f, logo, datos.encabezado, datos.encabezado.titulo, M, y) - 22;
    }
  };
  const asegurar = (alto: number): void => { if (y - alto < 50) nueva(true); };

  nueva(true);
  texto(page, r.consecutivo, M, y, { size: 18, font: f.negrita, color: AZUL });
  textoDerecha(page, pesosPdf(r.total), W - M, y, { size: 18, font: f.negrita });
  y -= 18;
  const resumen = [
    `Periodo: ${fechaIsoCorta(r.desde)} a ${fechaIsoCorta(r.hasta)}`,
    `${r.nSoportes} soporte${r.nSoportes === 1 ? "" : "s"}`,
    `Creada por ${r.creadaPor?.nombre ?? "(usuario eliminado)"} el ${formatFechaHora(r.createdAt)}`,
  ];
  resumen.forEach((l) => { texto(page, l, M, y, { size: 10, font: f.normal }); y -= 13; });
  if (r.estado === "ANULADA") {
    texto(page, `ANULADA${r.anuladaEn ? ` el ${formatFechaHora(r.anuladaEn)}` : ""}${r.anuladaPor ? ` por ${r.anuladaPor.nombre}` : ""}: ${r.motivoAnulacion ?? ""}`, M, y, { size: 10, font: f.negrita, color: ROJO });
    y -= 13;
  }
  if (r.observacion) {
    envolver(`Observación: ${r.observacion}`, f.normal, 9.5, ancho).slice(0, 4).forEach((l) => { texto(page, l, M, y, { size: 9.5, font: f.normal, color: GRIS }); y -= 12; });
  }
  y -= 10;

  // Tabla de soportes
  const col = { n: M + 4, fecha: M + 22, tipo: M + 72, tercero: M + 176, rubro: M + 316, doc: M + 408, valor: W - M - 4 };
  const cabecera = (): void => {
    page.drawRectangle({ x: M, y: y - 5, width: ancho, height: 17, color: AZUL_CLARO });
    const o = { size: 8, font: f.negrita, color: AZUL };
    texto(page, "#", col.n, y, o); texto(page, "Fecha", col.fecha, y, o); texto(page, "Tipo", col.tipo, y, o);
    texto(page, "Tercero", col.tercero, y, o); texto(page, "Rubro", col.rubro, y, o); texto(page, "Soporte", col.doc, y, o);
    textoDerecha(page, "Valor", col.valor, y, o);
    y -= 17;
  };
  texto(page, "SOPORTES", M, y, { size: 8, font: f.negrita, color: GRIS });
  y -= 14;
  cabecera();
  soportes.forEach((s, i) => {
    if (y - 22 < 50) { nueva(true); cabecera(); }
    const o = { size: 8.5, font: f.normal };
    texto(page, String(i + 1), col.n, y, o);
    texto(page, fechaIsoCorta(s.fechaGasto), col.fecha, y, o);
    texto(page, recortar(s.tipoEtiqueta, f.normal, 8.5, col.tercero - col.tipo - 6), col.tipo, y, o);
    texto(page, recortar(s.tercero, f.normal, 8.5, col.rubro - col.tercero - 6), col.tercero, y, o);
    texto(page, recortar(s.rubro.nombre, f.normal, 8.5, col.doc - col.rubro - 6), col.rubro, y, o);
    texto(page, recortar(s.recibo?.consecutivo ?? s.numero ?? "-", f.normal, 8.5, col.valor - col.doc - 60), col.doc, y, o);
    textoDerecha(page, pesosPdf(s.valor), col.valor, y, o);
    y -= 14;
    page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.3, color: LINEA });
  });
  textoDerecha(page, `Total ${pesosPdf(r.total)}`, W - M - 4, y - 2, { size: 10, font: f.negrita });
  y -= 30;

  // Totales por rubro
  asegurar(40 + porRubro.length * 14);
  texto(page, "TOTALES POR RUBRO (CUENTA SIESA)", M, y, { size: 8, font: f.negrita, color: GRIS });
  y -= 14;
  page.drawRectangle({ x: M, y: y - 5, width: ancho, height: 17, color: AZUL_CLARO });
  texto(page, "Cuenta", M + 4, y, { size: 8, font: f.negrita, color: AZUL });
  texto(page, "Rubro", M + 90, y, { size: 8, font: f.negrita, color: AZUL });
  texto(page, "Soportes", W - M - 130, y, { size: 8, font: f.negrita, color: AZUL });
  textoDerecha(page, "Valor", W - M - 4, y, { size: 8, font: f.negrita, color: AZUL });
  y -= 17;
  for (const t of porRubro) {
    asegurar(20);
    texto(page, t.cuentaSiesa || "-", M + 4, y, { size: 9, font: f.normal });
    texto(page, recortar(t.rubro, f.normal, 9, W - M - 140 - (M + 90)), M + 90, y, { size: 9, font: f.normal });
    texto(page, String(t.nSoportes), W - M - 130, y, { size: 9, font: f.normal });
    textoDerecha(page, pesosPdf(t.valor), W - M - 4, y, { size: 9, font: f.normal });
    y -= 14;
    page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.3, color: LINEA });
  }
  asegurar(24);
  texto(page, "TOTAL", M + 4, y - 2, { size: 10, font: f.negrita });
  textoDerecha(page, pesosPdf(r.total), W - M - 4, y - 2, { size: 10, font: f.negrita });
  const fin = pdf.getPageCount();
  for (let i = 0; i < fin; i++) {
    const p = pdf.getPage(i);
    texto(p, `Generado desde la plataforma BioSteel - ${formatFechaHora(new Date())}`, M, 24, { size: 7.5, font: f.normal, color: GRIS });
    textoDerecha(p, `Página ${i + 1} de ${fin}`, W - M, 24, { size: 7.5, font: f.normal, color: GRIS });
  }

  // ---------------- Soportes adjuntos ----------------
  const pieAdjunto = (p: PDFPage, n: number): void => {
    texto(p, `${r.consecutivo} - Soporte ${n} de ${soportes.length}`, 20, 8, { size: 7, font: f.normal, color: GRIS });
  };
  const paginaNota = (s: SoporteRelacionVista, n: number, nota: string): void => {
    const p = pdf.addPage([W, H]);
    texto(p, `Soporte ${n} de ${soportes.length} - ${s.tipoEtiqueta}`, M, H - M - 10, { size: 12, font: f.negrita, color: AZUL });
    texto(p, `${s.tercero} - ${pesosPdf(s.valor)} - ${fechaIsoCorta(s.fechaGasto)}`, M, H - M - 28, { size: 10, font: f.normal });
    envolver(nota, f.normal, 10, ancho).forEach((l, i) => texto(p, l, M, H - M - 56 - i * 13, { size: 10, font: f.normal, color: ROJO }));
    pieAdjunto(p, n);
  };

  for (let i = 0; i < soportes.length; i++) {
    const s = soportes[i]!;
    const n = i + 1;
    const antes = pdf.getPageCount();
    try {
      if (s.recibo) {
        const bytes = await pdfRecibo(await datosPdfRecibo(usuario, s.recibo.id));
        const src = await PDFDocument.load(bytes);
        (await pdf.copyPages(src, src.getPageIndices())).forEach((p) => pdf.addPage(p));
      } else if (s.archivo) {
        const a = await obtenerArchivo(usuario, "soporte", s.soporteId);
        if (a.mime === "application/pdf") {
          const src = await PDFDocument.load(a.contenido); // cifrado: lanza y cae a la nota
          (await pdf.copyPages(src, src.getPageIndices())).forEach((p) => pdf.addPage(p));
        } else {
          const img = await incrustarImagen(pdf, a.mime, a.contenido);
          if (img) {
            const p = pdf.addPage([W, H]);
            texto(p, `Soporte ${n} de ${soportes.length} - ${s.tipoEtiqueta}`, M, H - M, { size: 10, font: f.negrita, color: AZUL });
            texto(p, recortar(`${s.tercero} - ${pesosPdf(s.valor)} - ${fechaIsoCorta(s.fechaGasto)}`, f.normal, 9, ancho), M, H - M - 13, { size: 9, font: f.normal, color: GRIS });
            const t = ajustar(img.width, img.height, ancho, H - 2 * M - 40, 1.5);
            p.drawImage(img, { x: M + (ancho - t.w) / 2, y: H - M - 28 - t.h, width: t.w, height: t.h });
          } else {
            paginaNota(s, n, a.mime === "image/webp"
              ? "El soporte está en formato WEBP y no se puede incluir en el PDF. Consúltelo en la plataforma (Revisión de soportes)."
              : "El soporte no se pudo incluir en el PDF. Consúltelo en la plataforma (Revisión de soportes).");
          }
        }
      } else {
        paginaNota(s, n, "Este soporte no tiene archivo adjunto.");
      }
    } catch (e) {
      console.error(`pdf relación ${r.consecutivo}: soporte ${s.soporteId}:`, e);
      // Quita lo que alcanzó a copiarse de este soporte y deja la nota.
      for (let k = pdf.getPageCount() - 1; k >= antes; k--) pdf.removePage(k);
      paginaNota(s, n, "El soporte no se pudo incluir en el PDF (archivo dañado o protegido). Consúltelo en la plataforma.");
    }
    for (let k = antes; k < pdf.getPageCount(); k++) pieAdjunto(pdf.getPage(k), n);
  }

  if (datos.marcaAgua) for (const p of pdf.getPages()) marcaDeAgua(p, datos.marcaAgua, (f as Fuentes).negrita);
  return pdf.save();
}
