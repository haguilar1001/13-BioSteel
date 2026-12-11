// Solicitar la reposición de un fondo (?fondo=ID): gastos aprobados sin reponer, todos marcados por defecto.
// La responsable del fondo, o Contabilidad por ella, solicita; la capa de negocio vuelve a validar todo.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorCajaMenor, detalleFondo, formatoRecibo, gastosParaReposicion } from "@/lib/negocio/caja-menor";
import { enteroUrl, paginaFondos } from "../../_util";
import { pesos } from "../../_fmt";
import { FormAccion } from "../../_components/FormAccion";
import { solicitarReposicionAction } from "../actions";
import { SeleccionGastos } from "../_components/SeleccionGastos";

export default async function NuevaReposicionPage({ searchParams }: { searchParams: Promise<{ fondo?: string }> }) {
  const { u, a } = await paginaFondos();
  const fondoId = enteroUrl((await searchParams).fondo);
  if (!fondoId) notFound();
  let d;
  try { d = await detalleFondo(u, fondoId); } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  const f = d.fondo;
  const esResponsable = f.titular.id === a.titular?.id;
  if (!esResponsable && !(a.gestionar || a.revisar)) notFound();
  const gastos = await gastosParaReposicion(u, fondoId);

  return (
    <div className="card" style={{ maxWidth: 980 }}>
      <div className="chart-head">Solicitar reposición · {f.nombre}</div>
      <div className="card-body">
        <div className="cm-nota" style={{ marginBottom: 8 }}>
          Responsable: {f.titular.nombre} · gastado sin reponer {pesos(f.saldo.gastadoNoRepuesto)} · aprobado listo para reponer {pesos(f.saldo.aprobadoSinReposicion)}.
          Solo se reponen gastos <b>aprobados</b> por Contabilidad; los que siguen en revisión entrarán en la próxima.
        </div>
        {gastos.length === 0 ? (
          <>
            <div className="empty">No hay gastos aprobados pendientes de reponer en este fondo.</div>
            <Link href={`/caja-menor/fondos/${f.id}`} className="btn">Volver al fondo</Link>
          </>
        ) : (
          <FormAccion action={solicitarReposicionAction} etiqueta="Solicitar reposición" confirmar="Se enviará la solicitud a Contabilidad. ¿Continuar?">
            <input type="hidden" name="fondoId" value={f.id} />
            <SeleccionGastos
              gastos={gastos.map((g) => ({
                id: g.id, fechaGasto: g.fechaGasto.toLocaleDateString("en-CA", { timeZone: "UTC" }), rubro: g.rubro.nombre, tercero: g.tercero, detalle: g.detalle,
                origen: g.recibo ? `Recibo ${formatoRecibo(g.recibo.numero)}` : g.fondo ? "Fondo" : "Anticipo", valor: g.valor,
              }))}
            />
            <div className="field" style={{ marginTop: 10 }}>
              <label htmlFor="rp-obs">Observación (opcional)</label>
              <input id="rp-obs" name="observacion" maxLength={500} />
            </div>
          </FormAccion>
        )}
      </div>
    </div>
  );
}
