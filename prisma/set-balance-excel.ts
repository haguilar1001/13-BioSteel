// ==========================================================
// Importa el Balance (Estado de Situación Financiera) CONSOLIDADO desde el
// Excel de Estados Financieros (hoja "CONSOLIDADO BALANCE") a
// BalanceConsolidado. El parseo/persistencia vive en
// src/lib/negocio/importar-balance-excel.ts (compartido con la carga web).
//
// Uso:   npm run db:balance-excel
//        DRY=1 npm run db:balance-excel            (solo imprime, no escribe)
//        RUTA_BAL_XLSX="D:/ruta/archivo.xlsx" ANIO_BAL=2026 npm run db:balance-excel
// ==========================================================
import "./_env";
import { PrismaClient, Prisma } from "@prisma/client";
import fs from "node:fs";
import { parseBalanceExcel, persistirBalanceConsolidado } from "../src/lib/negocio/importar-balance-excel";

const prisma = new PrismaClient();

const ANIO = Number(process.env.ANIO_BAL ?? 2026);
const RUTA = process.env.RUTA_BAL_XLSX
  ?? `D:/Escritorio/Estados Financieros Consolidado ${ANIO} BioSteel.xlsx`;
const DRY = process.env.DRY === "1";

async function main() {
  if (!fs.existsSync(RUTA)) {
    console.error(`❌ No se encontró el Excel: ${RUTA}`);
    process.exit(1);
  }
  console.log(`📘 Leyendo Balance desde Excel: ${RUTA}${DRY ? "  (DRY-RUN)" : ""}`);
  const { hoja, anio, meses } = parseBalanceExcel(fs.readFileSync(RUTA));
  if (!meses.length) {
    console.error('❌ No se encontró la hoja "CONSOLIDADO BALANCE" con totales (TOTAL ACTIVO / TOTAL PASIVO).');
    process.exit(1);
  }
  const fmt = (v: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(v);
  for (const p of meses) {
    const cuadre = Math.abs(p.totalActivo - (p.totalPasivo + p.totalPatrimonio)) < 1 ? "✓ cuadra" : "✗ DESCUADRA";
    console.log(`   ✅ ${String(p.mes).padStart(2, "0")}: activo ${fmt(p.totalActivo)} · pasivo ${fmt(p.totalPasivo)} · patrim. ${fmt(p.totalPatrimonio)}  ${cuadre}`);
  }

  if (DRY) {
    console.log(`📘 DRY-RUN: hoja "${hoja}", ${meses.length} meses parseados (no se escribió nada).`);
    return;
  }
  const n = await persistirBalanceConsolidado(prisma, Prisma, anio ?? ANIO, meses);
  console.log(`✅ Balance importado desde Excel (${n} meses, año ${anio ?? ANIO}).`);
}

main()
  .catch((e) => { console.error("❌ Error importando Balance (Excel):", e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
