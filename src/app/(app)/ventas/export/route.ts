// Exporta a Excel las ventas por mes del año (vs año anterior, dif y % var),
// de toda la empresa o de una sede de Fundación Campbell (?sede=).
import type { NextRequest } from "next/server";
import { requireUsuario } from "@/server/auth-context";
import { puede } from "@/lib/rbac/authorize";
import { ventaMensualDetalle, aniosConVenta } from "@/lib/negocio/ventas";
import { mesesDeSede } from "@/lib/negocio/ventas-sede";
import { SEDES_CX } from "@/lib/negocio/sedes-cirugia";
import { libroDescarga } from "@/lib/xlsx-export";

const MES = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

export async function GET(req: NextRequest) {
  const usuario = await requireUsuario();
  if (!(await puede(usuario, "cxp.view"))) return new Response("No autorizado", { status: 403 });

  const anios = await aniosConVenta();
  const anioRaw = Number(req.nextUrl.searchParams.get("anio"));
  const anio = anios.includes(anioRaw) ? anioRaw : anios.length ? anios[anios.length - 1]! : new Date().getFullYear();

  const sede = SEDES_CX.find((s) => s.clave === req.nextUrl.searchParams.get("sede"));
  const porMes = (a: number) => (sede ? mesesDeSede(a, sede.clave) : ventaMensualDetalle(a));
  const [act, ant] = await Promise.all([porMes(anio), porMes(anio - 1)]);
  const totalAct = act.reduce((s, m) => s + m.venta, 0);
  const totalAnt = ant.reduce((s, m) => s + m.venta, 0);

  const cuerpo: (string | number)[][] = [];
  for (const m of act) {
    const va = ant[m.mes - 1]!.venta;
    if (m.venta === 0 && va === 0) continue;
    const dif = m.venta - va;
    cuerpo.push([MES[m.mes]!, m.venta, va, dif, va > 0 ? Number(((dif / va) * 100).toFixed(2)) : ""]);
  }
  const difT = totalAct - totalAnt;
  cuerpo.push(["TOTAL", totalAct, totalAnt, difT, totalAnt > 0 ? Number(((difT / totalAnt) * 100).toFixed(2)) : ""]);

  return libroDescarga({
    // Excel admite 31 caracteres en el nombre de la hoja.
    hoja: `${sede ? sede.nombre : "Ventas"} ${anio}`.slice(0, 31),
    encabezado: ["Mes", `Venta ${anio}`, `Venta ${anio - 1}`, "Dif. $", "% Var."],
    filas: cuerpo,
    anchos: [14, 18, 18, 18, 10],
    archivo: `ventas-por-mes-${anio}${sede ? `-${sede.clave}` : ""}.xlsx`,
  });
}
