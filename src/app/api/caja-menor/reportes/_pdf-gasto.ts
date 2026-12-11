// PDF del reporte "Gasto por rubro" (pdf-lib, A4 horizontal, helvetica). Cifras en pesos sin decimales.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { etiquetaPeriodo, type GastoRubro } from "@/lib/negocio/caja-menor";
import { formatCOP } from "@/lib/format";

const ANCHO = 842;
const ALTO = 595;
const M = 36;
const FILA = 16;
const MAX_PERIODOS = 12; // por página en el PDF; si hay más, se cortan en bloques

const dmy = (s: string): string => s.split("-").reverse().join("/");

/** pdf-lib con helvetica solo admite WinAnsi: quita lo que no se pueda dibujar. */
const limpio = (s: string): string => s.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");

export async function pdfGastoRubro(g: GastoRubro): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);

  // Bloques de periodos para que quepan las columnas.
  const bloques: string[][] = [];
  for (let i = 0; i < g.periodos.length || i === 0; i += MAX_PERIODOS) bloques.push(g.periodos.slice(i, i + MAX_PERIODOS));

  const colRubro = 190;
  const colCuenta = 70;
  const colTotal = 90;
  let page: PDFPage = doc.addPage([ANCHO, ALTO]);
  let y = ALTO - M;

  const texto = (t: string, x: number, yy: number, f: PDFFont, size = 8.5, derecha = false, ancho = 0) => {
    const s = limpio(t);
    const w = f.widthOfTextAtSize(s, size);
    page.drawText(s, { x: derecha ? x + ancho - w : x, y: yy, size, font: f, color: rgb(0.1, 0.1, 0.1) });
  };
  const recortar = (t: string, f: PDFFont, size: number, max: number): string => {
    let s = limpio(t);
    while (s.length > 1 && f.widthOfTextAtSize(s, size) > max) s = s.slice(0, -1);
    return s;
  };
  const encabezadoPagina = () => {
    texto("Caja menor Bink - Gasto por rubro (soportes aprobados)", M, y, negrita, 13);
    y -= 15;
    texto(`Fecha del gasto: ${dmy(g.desde)} a ${dmy(g.hasta)} · agrupado por ${g.agrupar === "mes" ? "mes" : "año"} · ${g.nSoportes} soportes · total ${formatCOP(g.total)}`, M, y, fuente, 9);
    y -= 22;
  };
  encabezadoPagina();

  bloques.forEach((periodos, bi) => {
    const util = ANCHO - 2 * M - colRubro - colCuenta - colTotal;
    const colP = Math.min(80, util / Math.max(periodos.length, 1));
    const xs = periodos.map((_, i) => M + colRubro + colCuenta + i * colP);
    const xTotal = M + colRubro + colCuenta + periodos.length * colP;

    const cabecera = () => {
      page.drawRectangle({ x: M - 2, y: y - 4, width: ANCHO - 2 * M + 4, height: FILA, color: rgb(0.92, 0.94, 0.96) });
      texto("Rubro", M, y, negrita);
      texto("Cuenta", M + colRubro, y, negrita);
      periodos.forEach((p, i) => texto(etiquetaPeriodo(p), xs[i]!, y, negrita, 8, true, colP - 6));
      texto("Total", xTotal, y, negrita, 8.5, true, colTotal - 6);
      y -= FILA + 2;
    };
    const nuevaPagina = () => {
      page = doc.addPage([ANCHO, ALTO]);
      y = ALTO - M;
      encabezadoPagina();
      cabecera();
    };

    if (y < M + 3 * FILA) nuevaPagina();
    else {
      if (bi > 0) y -= 8;
      cabecera();
    }
    const fila = (nombre: string, cuenta: string, valores: number[], total: number, fuerte: boolean) => {
      if (y < M + FILA) nuevaPagina();
      const f = fuerte ? negrita : fuente;
      if (fuerte) page.drawLine({ start: { x: M - 2, y: y + FILA - 4 }, end: { x: ANCHO - M + 2, y: y + FILA - 4 }, thickness: 0.6, color: rgb(0.5, 0.5, 0.5) });
      texto(recortar(nombre, f, 8.5, colRubro - 6), M, y, f);
      texto(recortar(cuenta, f, 8.5, colCuenta - 4), M + colRubro, y, f);
      valores.forEach((v, i) => texto(v ? formatCOP(v) : "-", xs[i]!, y, f, 8, true, colP - 6));
      texto(formatCOP(total), xTotal, y, f, 8.5, true, colTotal - 6);
      y -= FILA;
    };
    for (const f of g.filas) {
      const tot = periodos.reduce((s, p) => s + (f.porPeriodo[p] ?? 0), 0);
      if (tot === 0 && g.filas.length && periodos.length) { if (bloques.length > 1) continue; }
      fila(f.rubro, f.cuentaSiesa, periodos.map((p) => f.porPeriodo[p] ?? 0), bloques.length > 1 ? tot : f.total, false);
    }
    const totBloque = periodos.reduce((s, p) => s + (g.totalPorPeriodo[p] ?? 0), 0);
    fila("TOTAL", "", periodos.map((p) => g.totalPorPeriodo[p] ?? 0), bloques.length > 1 ? totBloque : g.total, true);
  });

  if (g.filas.length === 0) texto("Sin soportes aprobados en el periodo.", M, y, fuente, 10);

  const paginas = doc.getPages();
  paginas.forEach((p, i) => p.drawText(`Página ${i + 1} de ${paginas.length}`, { x: ANCHO - M - 70, y: 18, size: 8, font: fuente, color: rgb(0.4, 0.4, 0.4) }));
  return doc.save();
}
