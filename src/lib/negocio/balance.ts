// ==========================================================
// Balance (Estado de Situación Financiera) CONSOLIDADO. Lee
// BalanceConsolidado (importado del Excel de Estados Financieros, hoja
// "CONSOLIDADO BALANCE") y expone el saldo mes a mes por sección.
// A diferencia del PyG, el balance NO se acumula: cada mes es una foto al
// cierre. "Consolidado" = suma de las unidades de negocio, ya cuadrada en
// el Excel (Activo = Pasivo + Patrimonio).
// ==========================================================
import "server-only";
import { prisma } from "@/lib/db";

export type Seccion = "activo" | "pasivo" | "patrimonio";
export interface BalanceLinea { cuenta: string; valor: number; total?: boolean }

export interface BalanceMes {
  mes: number;
  totalActivo: number;
  activoCorriente: number;
  activoNoCorriente: number;
  totalPasivo: number;
  pasivoCorriente: number;
  pasivoNoCorriente: number;
  totalPatrimonio: number;
  utilidadEjercicio: number;
  // Derivados
  razonCorriente: number; // activo corriente / pasivo corriente
  endeudamiento: number;  // total pasivo / total activo  (%)
  secciones: Record<Seccion, BalanceLinea[]>;
}

const pct = (n: number, d: number) => (d !== 0 ? (n / d) * 100 : 0);
const ratio = (n: number, d: number) => (d !== 0 ? n / d : 0);

/** Meses (1–12) con Balance cargado, ascendente. */
export async function mesesConBalance(anio: number): Promise<number[]> {
  const rows = await prisma.balanceConsolidado.findMany({ where: { anio }, select: { mes: true }, orderBy: { mes: "asc" } });
  return rows.map((r) => r.mes);
}

export async function listarBalance(anio: number): Promise<BalanceMes[]> {
  const rows = await prisma.balanceConsolidado.findMany({ where: { anio }, orderBy: { mes: "asc" } });
  return rows.map((r) => {
    const totalActivo = r.totalActivo.toNumber();
    const totalPasivo = r.totalPasivo.toNumber();
    const activoCorriente = r.activoCorriente.toNumber();
    const pasivoCorriente = r.pasivoCorriente.toNumber();
    const secciones = (r.detalle as unknown as Record<Seccion, BalanceLinea[]> | null)
      ?? { activo: [], pasivo: [], patrimonio: [] };
    return {
      mes: r.mes,
      totalActivo,
      activoCorriente,
      activoNoCorriente: r.activoNoCorriente.toNumber(),
      totalPasivo,
      pasivoCorriente,
      pasivoNoCorriente: r.pasivoNoCorriente.toNumber(),
      totalPatrimonio: r.totalPatrimonio.toNumber(),
      utilidadEjercicio: r.utilidadEjercicio.toNumber(),
      razonCorriente: ratio(activoCorriente, pasivoCorriente),
      endeudamiento: pct(totalPasivo, totalActivo),
      secciones,
    };
  });
}
