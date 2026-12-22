// ==========================================================
// Venta neta de Fundación Campbell abierta por sede (principal / José Mejía).
// Los agregados (VentaCliente, VentaDia…) no traen la sucursal, así que se
// calcula desde VentaDoc con el MISMO motor de la carga (agregarVentas): las
// dos sedes suman exactamente lo que VentaCliente tiene para Campbell.
// ==========================================================
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { agregarVentas, construirNanMeses } from "./importar-ventas";
import { docABitVenta } from "./escribir-ventas";
import { nroClave, type ParamNC } from "./nota-credito";
import { IPS_CAMPBELL, type SedeCx } from "./sedes-cirugia";
import { ventaMensualDetalleCliente, type FilaLinea, type MesVenta, type VentaDiaFila } from "./ventas";

/** "Desc. sucursal factura" de José Mejía (VentaDoc la guarda en mayúsculas). */
const SUC_JOSE_MEJIA = "JOSE MEJIA";

function whereSedeVenta(anio: number, sede: SedeCx): Prisma.VentaDocWhereInput {
  const jm: Prisma.VentaDocWhereInput = { suc: { contains: SUC_JOSE_MEJIA } };
  return { anio, cliente: IPS_CAMPBELL, ...(sede === "jose-mejia" ? jm : { NOT: jm }) };
}

/** ¿Hay facturación de José Mejía en el año? (si no, no hay sedes que separar) */
export async function hayVentaJoseMejia(anio: number): Promise<boolean> {
  return (await prisma.ventaDoc.findFirst({ where: whereSedeVenta(anio, "jose-mejia"), select: { id: true } })) != null;
}

export interface VentaSede {
  meses: MesVenta[];
  /** Venta neta por línea, limitada a los meses pedidos. */
  lineas(meses?: number[]): FilaLinea[];
  dias(mes: number): VentaDiaFila[];
}

export async function ventaDeSede(anio: number, sede: SedeCx): Promise<VentaSede> {
  const [docs, nans, params, excl] = await Promise.all([
    prisma.ventaDoc.findMany({ where: whereSedeVenta(anio, sede) }),
    // Una devolución de cualquier fecha puede anular el descuento de la factura.
    prisma.ventaDoc.findMany({ where: { tipo: "NAN", cliente: IPS_CAMPBELL }, select: { tipo: true, fbd: true, anio: true, mes: true } }),
    prisma.parametroNotaCredito.findMany(),
    prisma.exclusionNC.findMany({ where: { concepto: "TODOS" } }),
  ]);
  const p: ParamNC[] = params.map((x) => ({ ips: x.ips, concepto: x.concepto, pct: x.pct.toNumber(), ini: x.fechaInicio.getTime(), fin: x.fechaFin.getTime() }));
  const agg = agregarVentas(docs.map(docABitVenta), p, new Set(excl.map((x) => nroClave(x.nroDocumento))), new Map(), construirNanMeses(nans));

  const meses = Array.from({ length: 12 }, (_, i) => {
    const deMes = agg.porCliente.filter((c) => c.mes === i + 1);
    return { mes: i + 1, venta: deMes.reduce((s, c) => s + c.valor, 0), costo: deMes.reduce((s, c) => s + c.costo, 0) };
  });
  return {
    meses,
    lineas(filtro) {
      const m = new Map<string, FilaLinea>();
      for (const l of agg.porLinea) {
        if (filtro?.length && !filtro.includes(l.mes)) continue;
        const e = m.get(l.linea) ?? { linea: l.linea, valor: 0, costo: 0 };
        e.valor += l.valor; e.costo += l.costo;
        m.set(l.linea, e);
      }
      return [...m.values()].sort((a, b) => b.valor - a.valor);
    },
    dias: (mes) => agg.porDia.filter((d) => d.mes === mes).map((d) => ({ dia: d.dia, valor: d.valor })).sort((a, b) => a.dia - b.dia),
  };
}

/** Meses de una sede en un año. Sin José Mejía ese año, la principal es todo Campbell. */
export async function mesesDeSede(anio: number, sede: SedeCx): Promise<MesVenta[]> {
  if (sede === "campbell" && !(await hayVentaJoseMejia(anio))) return ventaMensualDetalleCliente(anio, [IPS_CAMPBELL]);
  return (await ventaDeSede(anio, sede)).meses;
}
