// Legalizar: crea un soporte, o edita uno propio EN_REVISION (?soporte=ID).
import { notFound } from "next/navigation";
import {
  ETIQUETA_ESTADO, ETIQUETA_TIPO_SOPORTE, TIPOS_SOPORTE, detalleSoporte, fondosParaLegalizar, hoyBogota, listarRubros, misFondos, obtenerConfig,
  transferenciasParaLegalizar,
} from "@/lib/negocio/caja-menor";
import { formatFecha } from "@/lib/format";
import { eliminarSoporteAction } from "../actions";
import { enteroUrl, paginaCM } from "../_util";
import { FormAccion } from "../_components/FormAccion";
import type { FondoOpcion } from "../_components/DestinoFondo";
import { FormLegalizar, type SoporteInicial } from "../_components/FormLegalizar";

export default async function LegalizarPage({ searchParams }: { searchParams: Promise<{ soporte?: string; transferencia?: string; fondo?: string }> }) {
  const { u, a } = await paginaCM((x) => x.propia);
  const sp = await searchParams;
  const soporteId = enteroUrl(sp.soporte);

  let inicial: SoporteInicial | undefined;
  if (soporteId) {
    let s;
    try { s = await detalleSoporte(u, soporteId); } catch { notFound(); }
    // Solo el dueño edita, y solo mientras está en revisión.
    if (s.titularId !== a.titular?.id || s.estado !== "EN_REVISION") notFound();
    inicial = {
      soporteId: s.id, tipo: s.tipo, rubroId: s.rubro.id, fechaGasto: formatFechaIso(s.fechaGasto), valor: s.valor,
      tercero: s.tercero, terceroDoc: s.terceroDoc, detalle: s.detalle, numero: s.numero ?? "", cufe: s.cufe ?? "",
      justificacion: s.justificacion ?? "",
      fondoId: s.fondo?.id ?? null,
      aplicaciones: s.aplicaciones.map((x) => ({ transferenciaId: x.transferencia.id, valor: x.valor })),
      nombreArchivo: s.archivo?.nombreArchivo ?? null,
    };
  }

  const [ts, rubrosTodos, config, fondosVista] = await Promise.all([
    transferenciasParaLegalizar(u, soporteId), listarRubros(), obtenerConfig(), inicial?.fondoId ? misFondos(u) : fondosParaLegalizar(u),
  ]);
  // Disponible sin contar el soporte que se edita (está EN_REVISION: ya cuenta como gastado).
  const fondos: FondoOpcion[] = fondosVista
    .filter((f) => f.activo || f.id === inicial?.fondoId)
    .map((f) => ({ id: f.id, nombre: f.nombre, esPrincipal: f.esPrincipal, monto: f.monto, disponible: f.saldo.disponible + (inicial && f.id === inicial.fondoId ? inicial.valor : 0) }));
  const rubros = rubrosTodos.filter((r) => r.activo || r.id === inicial?.rubroId).map((r) => ({ id: r.id, nombre: r.nombre }));

  return (
    <div className="card" style={{ maxWidth: 820 }}>
      <div className="chart-head">{inicial ? "Editar soporte" : "Legalizar un gasto"}</div>
      {rubros.length === 0 ? (
        <div className="empty">No hay rubros activos. Avise a Contabilidad.</div>
      ) : (
        <FormLegalizar
          transferencias={ts.map((t) => ({ id: t.id, consecutivo: t.consecutivo, fecha: t.fecha, saldo: t.saldos.comprometido, etiquetaEstado: ETIQUETA_ESTADO[t.estado] }))}
          rubros={rubros}
          tipos={TIPOS_SOPORTE.map((t) => ({ valor: t, etiqueta: ETIQUETA_TIPO_SOPORTE[t] }))}
          tope={config.topeSoporte}
          hoy={hoyBogota()}
          inicial={inicial}
          preseleccion={enteroUrl(sp.transferencia)}
          fondos={fondos}
          fondoPreseleccion={enteroUrl(sp.fondo)}
          key={soporteId ?? "nuevo"}
        />
      )}
      {inicial && (
        <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
          <FormAccion action={eliminarSoporteAction} etiqueta="Eliminar este soporte" peligro compacto confirmar="¿Eliminar este soporte? No se puede deshacer.">
            <input type="hidden" name="soporteId" value={inicial.soporteId} />
          </FormAccion>
        </div>
      )}
    </div>
  );
}

/** Columna @db.Date -> "AAAA-MM-DD" para el input de fecha. */
function formatFechaIso(d: Date): string {
  const [dd, mm, aaaa] = formatFecha(d).split("/");
  return `${aaaa}-${mm}-${dd}`;
}
