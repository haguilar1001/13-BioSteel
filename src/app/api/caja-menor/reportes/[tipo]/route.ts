// ==========================================================
// Descargas de reportes de caja menor.
// GET /api/caja-menor/reportes/[tipo]?...   tipo: arqueo | conciliacion | gasto-rubro | antiguedad | relacion | reposicion
// - 401 sin sesión. Los reportes piden cajamenor.ver; "relacion" (Excel del detalle de una relación)
//   lo decide detalleRelacion (cajamenor.revisar o cajamenor.ver).
// - Excel por omisión; gasto-rubro también en PDF con formato=pdf.
// - Los errores de negocio salen como 400 con su mensaje; el resto, 500 genérico.
// ==========================================================
import { NextResponse } from "next/server";
import { getUsuarioActual } from "@/lib/auth/current-user";
import {
  ErrorCajaMenor, detalleRelacion, detalleReposicion, hojasAntiguedad, hojasArqueo, hojasConciliacion, hojasGastoRubro, hojasRelacion, hojasReposicion, pesosDesdeTexto,
  reporteAntiguedad, reporteArqueo, reporteConciliacion, reporteGastoRubro,
} from "@/lib/negocio/caja-menor";
import { libroMultiDescarga } from "@/lib/xlsx-export";
import { pdfGastoRubro } from "../_pdf-gasto";

function json(estado: number, mensaje: string): NextResponse {
  return NextResponse.json({ error: mensaje }, { status: estado, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

const vacio = (v: string | null): string | undefined => (v && v.trim() ? v.trim() : undefined);
const entero = (v: string | null): number | undefined => (v && /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : undefined);

export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const usuario = await getUsuarioActual();
  if (!usuario) return json(401, "Sesión requerida.");
  const { tipo } = await params;
  const q = new URL(req.url).searchParams;

  try {
    switch (tipo) {
      case "arqueo": {
        const digitado = vacio(q.get("saldoTarjetaMadre"));
        const saldo = digitado ? pesosDesdeTexto(digitado) : null;
        if (digitado && saldo == null) return json(400, "El saldo de la tarjeta madre debe ser un número entero de pesos.");
        const a = await reporteArqueo(usuario, { corte: vacio(q.get("corte")), saldoTarjetaMadre: saldo });
        return libroMultiDescarga({ hojas: hojasArqueo(a), archivo: `caja-menor-arqueo-${a.corte}.xlsx` });
      }
      case "conciliacion": {
        const c = await reporteConciliacion(usuario, { mes: vacio(q.get("mes")) });
        return libroMultiDescarga({ hojas: hojasConciliacion(c), archivo: `caja-menor-conciliacion-${c.mes}.xlsx` });
      }
      case "antiguedad": {
        const a = await reporteAntiguedad(usuario, { corte: vacio(q.get("corte")) });
        return libroMultiDescarga({ hojas: hojasAntiguedad(a), archivo: `caja-menor-antiguedad-${a.corte}.xlsx` });
      }
      case "gasto-rubro": {
        const g = await reporteGastoRubro(usuario, {
          desde: vacio(q.get("desde")), hasta: vacio(q.get("hasta")),
          agrupar: q.get("agrupar") === "anio" ? "anio" : "mes", titularId: entero(q.get("titularId")), fondoId: entero(q.get("fondoId")),
        });
        const base = `caja-menor-gasto-por-rubro-${g.desde}-a-${g.hasta}`;
        if (q.get("formato") === "pdf") {
          const bytes = await pdfGastoRubro(g);
          return new NextResponse(new Uint8Array(bytes), {
            status: 200,
            headers: {
              "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${base}.pdf"`,
              "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
            },
          });
        }
        return libroMultiDescarga({ hojas: hojasGastoRubro(g), archivo: `${base}.xlsx` });
      }
      case "relacion": {
        const id = entero(q.get("id"));
        if (!id) return json(404, "La relación no existe.");
        const d = await detalleRelacion(usuario, id);
        return libroMultiDescarga({ hojas: hojasRelacion(d), archivo: `${d.relacion.consecutivo}.xlsx` });
      }
      case "reposicion": {
        const id = entero(q.get("id"));
        if (!id) return json(404, "La reposición no existe.");
        const d = await detalleReposicion(usuario, id);
        return libroMultiDescarga({ hojas: hojasReposicion(d), archivo: `${d.reposicion.consecutivo}.xlsx` });
      }
      default:
        return json(404, "El reporte no existe.");
    }
  } catch (e) {
    if (e instanceof ErrorCajaMenor) return json(400, e.message);
    console.error("caja-menor reportes:", e);
    return json(500, "No se pudo generar el reporte.");
  }
}
