// ==========================================================
// PDF de caja menor — piezas comunes (pdf-lib, JS puro).
// - Encabezado estándar de formatos de BioSteel: logo | título | código,
//   versión y fecha del formato (vienen de la configuración del módulo).
// - Marca de agua diagonal, texto envuelto, imágenes (solo JPG y PNG: pdf-lib
//   no embebe WEBP; sin conversor en el proyecto, se omite con una nota).
// Las fuentes estándar del PDF solo cubren Latin-1: lo demás se cambia por "?".
// ==========================================================
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";

export const EMPRESA = "BioSteel de Colombia S.A.S";

export const AZUL = rgb(0x2a / 255, 0x4f / 255, 0x98 / 255);
export const AZUL_CLARO = rgb(0xea / 255, 0xf1 / 255, 0xf9 / 255);
export const TINTA = rgb(0x1b / 255, 0x24 / 255, 0x30 / 255);
export const GRIS = rgb(0x64 / 255, 0x74 / 255, 0x8b / 255);
export const LINEA = rgb(0xd8 / 255, 0xe2 / 255, 0xef / 255);
export const ROJO = rgb(0xb8 / 255, 0x3a / 255, 0x3a / 255);

/** Carta vertical (puntos). */
export const CARTA = { W: 612, H: 792 } as const;

export interface Fuentes { normal: PDFFont; negrita: PDFFont }

export async function crearFuentes(pdf: PDFDocument): Promise<Fuentes> {
  return { normal: await pdf.embedFont(StandardFonts.Helvetica), negrita: await pdf.embedFont(StandardFonts.HelveticaBold) };
}

/** Solo Latin-1 imprimible; lo demás (flechas, emojis, saltos) se cambia por "?" o espacio. */
export function limpio(t: string): string {
  return t.replace(/[\r\n\t]+/g, " ").replace(/[^ -~ -ÿ]/g, "?");
}

/** Parte un texto en líneas que quepan en `ancho` (una palabra más larga que el ancho se corta). */
export function envolver(texto: string, font: PDFFont, size: number, ancho: number): string[] {
  const out: string[] = [];
  let linea = "";
  const meter = (palabra: string) => {
    let p = palabra;
    while (font.widthOfTextAtSize(p, size) > ancho && p.length > 1) {
      let n = p.length - 1;
      while (n > 1 && font.widthOfTextAtSize(p.slice(0, n), size) > ancho) n--;
      out.push(p.slice(0, n));
      p = p.slice(n);
    }
    return p;
  };
  for (const palabra of limpio(texto).split(/\s+/).filter(Boolean)) {
    const prueba = linea ? `${linea} ${palabra}` : palabra;
    if (font.widthOfTextAtSize(prueba, size) <= ancho) linea = prueba;
    else {
      if (linea) out.push(linea);
      linea = meter(palabra);
    }
  }
  if (linea) out.push(linea);
  return out.length ? out : [""];
}

/** Recorta con "..." para que quepa en una línea. */
export function recortar(texto: string, font: PDFFont, size: number, ancho: number): string {
  const t = limpio(texto);
  if (font.widthOfTextAtSize(t, size) <= ancho) return t;
  let n = t.length;
  while (n > 1 && font.widthOfTextAtSize(`${t.slice(0, n)}...`, size) > ancho) n--;
  return `${t.slice(0, n)}...`;
}

export function texto(
  page: PDFPage, t: string, x: number, y: number,
  o: { size?: number; font: PDFFont; color?: RGB },
): void {
  page.drawText(limpio(t), { x, y, size: o.size ?? 10, font: o.font, color: o.color ?? TINTA });
}

export function textoDerecha(
  page: PDFPage, t: string, xFin: number, y: number,
  o: { size?: number; font: PDFFont; color?: RGB },
): void {
  const w = o.font.widthOfTextAtSize(limpio(t), o.size ?? 10);
  texto(page, t, xFin - w, y, o);
}

/** "2026-12-09" -> "09/12/2026" (día solo, sin zona horaria). */
export function fechaIsoCorta(s: string): string {
  const [a, m, d] = s.split("-");
  return a && m && d ? `${d}/${m}/${a}` : s;
}

const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
/** $ 1.234.567 */
export const pesosPdf = (n: number): string => `$ ${nf.format(Math.round(n))}`;

export function cargarLogo(pdf: PDFDocument): Promise<PDFImage | null> {
  try {
    return pdf.embedPng(fs.readFileSync(path.join(process.cwd(), "public", "BIOSTEEL.png"))).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

export interface DatosEncabezado { titulo: string; formatoCodigo: string; formatoVersion: string; formatoFecha: string | null }

/**
 * Encabezado de formato: tabla de 3 celdas (logo | título | código / versión / fecha).
 * Dibuja desde `yTope` hacia abajo y devuelve la `y` donde termina.
 */
export function dibujarEncabezado(
  page: PDFPage, f: Fuentes, logo: PDFImage | null, enc: DatosEncabezado, tituloFormato: string,
  margen: number, yTope: number,
): number {
  const { W } = CARTA;
  const x0 = margen, x1 = W - margen, alto = 62;
  const w1 = 120, w3 = 150;
  const xa = x0 + w1, xb = x1 - w3;
  const yBase = yTope - alto;
  const borde = { borderColor: AZUL, borderWidth: 1 } as const;
  page.drawRectangle({ x: x0, y: yBase, width: x1 - x0, height: alto, ...borde });
  page.drawLine({ start: { x: xa, y: yBase }, end: { x: xa, y: yTope }, thickness: 1, color: AZUL });
  page.drawLine({ start: { x: xb, y: yBase }, end: { x: xb, y: yTope }, thickness: 1, color: AZUL });

  if (logo) {
    const h = 40, w = Math.min((logo.width / logo.height) * h, w1 - 16);
    page.drawImage(logo, { x: x0 + 8, y: yBase + (alto - h) / 2, width: w, height: (w / logo.width) * logo.height });
  }

  // Título (centrado en la celda del medio)
  const ancho = xb - xa - 12;
  const lineasTit = envolver(tituloFormato.toUpperCase(), f.negrita, 12, ancho);
  const bloque = lineasTit.length * 14 + 12;
  let ty = yBase + alto / 2 + bloque / 2 - 12;
  lineasTit.forEach((l) => {
    texto(page, l, xa + (xb - xa - f.negrita.widthOfTextAtSize(limpio(l), 12)) / 2, ty, { size: 12, font: f.negrita, color: AZUL });
    ty -= 14;
  });
  const sub = EMPRESA;
  texto(page, sub, xa + (xb - xa - f.normal.widthOfTextAtSize(sub, 8)) / 2, ty - 2, { size: 8, font: f.normal, color: GRIS });

  // Código / versión / fecha
  const datos: [string, string][] = [
    ["Código", enc.formatoCodigo || "-"],
    ["Versión", enc.formatoVersion || "-"],
    ["Fecha", enc.formatoFecha ? fechaIsoCorta(enc.formatoFecha) : "-"],
  ];
  const fh = alto / 3;
  datos.forEach(([k, v], i) => {
    const yy = yTope - fh * (i + 1);
    if (i > 0) page.drawLine({ start: { x: xb, y: yy + fh }, end: { x: x1, y: yy + fh }, thickness: 0.5, color: AZUL });
    texto(page, `${k}:`, xb + 6, yy + fh / 2 - 3, { size: 8, font: f.negrita, color: GRIS });
    texto(page, recortar(v, f.normal, 9, w3 - 58), xb + 50, yy + fh / 2 - 3, { size: 9, font: f.normal });
  });
  return yBase;
}

/** Marca de agua diagonal centrada en la página. */
export function marcaDeAgua(page: PDFPage, textoMarca: string, font: PDFFont): void {
  const { width, height } = page.getSize();
  const t = limpio(textoMarca);
  const size = Math.min(60, (width * 0.95) / Math.max(8, t.length) * 1.55);
  const w = font.widthOfTextAtSize(t, size);
  const ang = (35 * Math.PI) / 180;
  const cx = width / 2, cy = height / 2;
  page.drawText(t, {
    x: cx - (w / 2) * Math.cos(ang) + (size * 0.35) * Math.sin(ang),
    y: cy - (w / 2) * Math.sin(ang) - (size * 0.35) * Math.cos(ang),
    size, font, color: rgb(0.8, 0.2, 0.2), opacity: 0.2, rotate: degrees(35),
  });
}

/** JPG o PNG embebido en el PDF; WEBP, otro formato o archivo dañado -> null (la pieza que llama pone una nota). */
export async function incrustarImagen(pdf: PDFDocument, mime: string, bytes: Uint8Array): Promise<PDFImage | null> {
  try {
    if (mime === "image/jpeg") return await pdf.embedJpg(bytes);
    if (mime === "image/png") return await pdf.embedPng(bytes);
  } catch {
    /* imagen que pdf-lib no entiende (p. ej. JPEG CMYK): se omite con nota */
  }
  return null;
}

/** Ajusta una imagen dentro de una caja conservando la proporción (sin ampliar más de `ampliar` veces). */
export function ajustar(ancho: number, alto: number, maxW: number, maxH: number, ampliar = 1): { w: number; h: number } {
  const e = Math.min(maxW / ancho, maxH / alto, ampliar);
  return { w: ancho * e, h: alto * e };
}
