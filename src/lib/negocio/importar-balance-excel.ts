// ==========================================================
// Parseo + persistencia del Balance (Estado de Situación Financiera)
// CONSOLIDADO desde el Excel de Estados Financieros. Módulo compartido por:
//   · el CLI  prisma/set-balance-excel.ts
//   · la carga web  src/lib/negocio/cargas.ts (va dentro del mismo archivo
//     que el PyG: hoja "CONSOLIDADO BALANCE" del libro de Estados Financieros)
// El parseo (parseBalanceExcel) es PURO; persistirBalanceConsolidado recibe
// el cliente Prisma.
//
// Estructura de la hoja "CONSOLIDADO BALANCE":
//   fila 3: encabezado  A=CONCEPTO · B=DESCRIPCIÓN · C..N = ENERO..DICIEMBRE
//   col B = nombre de la cuenta · una columna por mes con el saldo.
//   Secciones ACTIVO / PASIVO / PATRIMONIO delimitadas por sus TOTALES
//   (TOTAL ACTIVO, TOTAL PASIVO, TOTAL PASIVO Y PATRIMONIO).
// ==========================================================
import * as XLSX from "xlsx";
import type { PrismaClient, Prisma } from "@prisma/client";

const MESES_COL: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
  julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const num = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v ?? "").trim();
  if (!s) return 0;
  const limpio = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  return Number(limpio.replace(/[^\d.-]/g, "")) || 0;
};

export type Seccion = "activo" | "pasivo" | "patrimonio";
export interface BalanceLinea { cuenta: string; valor: number; total?: boolean }
export interface BalanceMesParsed {
  mes: number;
  totalActivo: number; activoCorriente: number; activoNoCorriente: number;
  totalPasivo: number; pasivoCorriente: number; pasivoNoCorriente: number;
  totalPatrimonio: number; utilidadEjercicio: number;
  secciones: Record<Seccion, BalanceLinea[]>;
}
export interface BalanceExcelParseado { hoja: string; anio: number | null; meses: BalanceMesParsed[]; }

// Un renglón es un TOTAL (negrita) si su etiqueta contiene la palabra "total".
const esTotal = (nlabel: string) => /\btotal\b/.test(nlabel);
// Etiquetas que NO son cuentas del balance (chequeo de cuadre, encabezados).
const esRuido = (nlabel: string) =>
  !nlabel || nlabel === "concepto" || nlabel === "descripcion" || nlabel.startsWith("diferencia");

function hallarHoja(wb: XLSX.WorkBook): string | null {
  // Preferimos la hoja cuyo nombre contenga "consolidado" y "balance".
  const exacta = wb.SheetNames.find((n) => {
    const x = norm(n);
    return x.includes("consolidado") && x.includes("balance");
  });
  if (exacta) return exacta;
  // Si no, cualquier hoja que al leerla tenga TOTAL ACTIVO / TOTAL PASIVO.
  return null;
}

/** Parsea la hoja "CONSOLIDADO BALANCE" del libro. */
export function parseBalanceExcel(buffer: Buffer): BalanceExcelParseado {
  const wb = XLSX.read(buffer, { type: "buffer" });
  const hoja = hallarHoja(wb);
  if (!hoja) return { hoja: "", anio: null, meses: [] };
  const ws = wb.Sheets[hoja]!;
  const filas: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });

  // Año desde un título "BALANCE AÑO 2026" si aparece.
  let anio: number | null = null;
  for (let r = 0; r < Math.min(filas.length, 4); r++) {
    const txt = (filas[r] ?? []).map((c) => String(c ?? "")).join(" ");
    const m = txt.match(/\b(20\d{2})\b/);
    if (m) { anio = Number(m[1]); break; }
  }

  // Encabezado: la fila cuya col B (índice 1) normaliza a "descripcion".
  let hr = -1;
  for (let r = 0; r < filas.length; r++) {
    if (norm(filas[r]?.[1]) === "descripcion") { hr = r; break; }
  }
  if (hr < 0) return { hoja, anio, meses: [] };

  // Mapa columna→mes a partir del encabezado (C en adelante, índice ≥ 2).
  const header = filas[hr] ?? [];
  const colMes: { col: number; mes: number }[] = [];
  for (let c = 2; c < header.length; c++) {
    const mes = MESES_COL[norm(header[c])];
    if (mes) colMes.push({ col: c, mes });
  }
  if (!colMes.length) return { hoja, anio, meses: [] };

  // Recorremos las filas de datos marcando la sección por sus totales.
  interface FilaBal { nlabel: string; label: string; vals: Record<number, number> }
  const datos: FilaBal[] = [];
  for (let r = hr + 1; r < filas.length; r++) {
    const label = String(filas[r]?.[1] ?? "").trim();
    const nlabel = norm(label);
    if (esRuido(nlabel)) continue;
    const vals: Record<number, number> = {};
    for (const { col, mes } of colMes) vals[mes] = num(filas[r]?.[col]);
    datos.push({ nlabel, label, vals });
  }

  // Sección de cada fila: hasta "total activo" → activo; hasta "total pasivo"
  // → pasivo; el resto → patrimonio. Los totales pertenecen a su propia sección.
  let seccion: Seccion = "activo";
  const porFila: { f: FilaBal; sec: Seccion }[] = [];
  for (const f of datos) {
    porFila.push({ f, sec: seccion });
    if (f.nlabel === "total activo") seccion = "pasivo";
    else if (f.nlabel === "total pasivo") seccion = "patrimonio";
  }

  // Meses presentes: los que tienen un "total activo" con saldo distinto de 0.
  const totalActivoPorMes: Record<number, number> = {};
  const activoCorrPorMes: Record<number, number> = {};
  const activoNoCorrPorMes: Record<number, number> = {};
  const totalPasivoPorMes: Record<number, number> = {};
  const pasivoCorrPorMes: Record<number, number> = {};
  const pasivoNoCorrPorMes: Record<number, number> = {};
  const totalPatrPorMes: Record<number, number> = {};
  const utilEjePorMes: Record<number, number> = {};
  for (const { f } of porFila) {
    const set = (dst: Record<number, number>) => { for (const { mes } of colMes) dst[mes] = f.vals[mes] ?? 0; };
    if (f.nlabel === "total activo") set(totalActivoPorMes);
    else if (f.nlabel === "total activo corriente") set(activoCorrPorMes);
    else if (f.nlabel === "total activo no corriente") set(activoNoCorrPorMes);
    else if (f.nlabel === "total pasivo") set(totalPasivoPorMes);
    else if (f.nlabel === "total pasivo corriente") set(pasivoCorrPorMes);
    else if (f.nlabel === "total pasivo no corriente") set(pasivoNoCorrPorMes);
    else if (f.nlabel === "total patrimonio") set(totalPatrPorMes);
    else if (f.nlabel === "utilidad del ejercicio") set(utilEjePorMes);
  }

  const meses: BalanceMesParsed[] = [];
  for (const { mes } of colMes) {
    if ((totalActivoPorMes[mes] ?? 0) === 0) continue; // mes sin cargar
    const secciones: Record<Seccion, BalanceLinea[]> = { activo: [], pasivo: [], patrimonio: [] };
    for (const { f, sec } of porFila) {
      secciones[sec].push({ cuenta: f.label, valor: f.vals[mes] ?? 0, ...(esTotal(f.nlabel) ? { total: true } : {}) });
    }
    meses.push({
      mes,
      totalActivo: totalActivoPorMes[mes] ?? 0,
      activoCorriente: activoCorrPorMes[mes] ?? 0,
      activoNoCorriente: activoNoCorrPorMes[mes] ?? 0,
      totalPasivo: totalPasivoPorMes[mes] ?? 0,
      pasivoCorriente: pasivoCorrPorMes[mes] ?? 0,
      pasivoNoCorriente: pasivoNoCorrPorMes[mes] ?? 0,
      totalPatrimonio: totalPatrPorMes[mes] ?? 0,
      utilidadEjercicio: utilEjePorMes[mes] ?? 0,
      secciones,
    });
  }
  meses.sort((a, b) => a.mes - b.mes);
  return { hoja, anio, meses };
}

/** Upsert por [anio, mes]: agrega/actualiza los meses parseados, sin tocar el resto. */
export async function persistirBalanceConsolidado(
  prisma: PrismaClient, PrismaNS: typeof Prisma, anio: number, meses: BalanceMesParsed[],
): Promise<number> {
  const dec = (v: number) => new PrismaNS.Decimal(Math.round(v * 100) / 100);
  let n = 0;
  for (const p of meses) {
    const data = {
      totalActivo: dec(p.totalActivo), activoCorriente: dec(p.activoCorriente), activoNoCorriente: dec(p.activoNoCorriente),
      totalPasivo: dec(p.totalPasivo), pasivoCorriente: dec(p.pasivoCorriente), pasivoNoCorriente: dec(p.pasivoNoCorriente),
      totalPatrimonio: dec(p.totalPatrimonio), utilidadEjercicio: dec(p.utilidadEjercicio),
      detalle: p.secciones as unknown as Prisma.InputJsonValue,
    };
    await prisma.balanceConsolidado.upsert({
      where: { anio_mes: { anio, mes: p.mes } },
      update: data,
      create: { anio, mes: p.mes, ...data },
    });
    n++;
  }
  return n;
}
