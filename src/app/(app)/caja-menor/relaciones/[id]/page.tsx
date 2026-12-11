// Detalle de una relación de legalización: datos, soportes, totales por rubro (cuenta Siesa), PDF, Excel y anulación.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorCajaMenor, detalleRelacion } from "@/lib/negocio/caja-menor";
import { Monto } from "../../../_components/Monto";
import { enteroUrl, paginaCM } from "../../_util";
import { fechaCorta } from "../../_fmt";
import { FormAccion } from "../../_components/FormAccion";
import { EstadoSoporteTag } from "../../_components/Estados";
import { anularRelacionAction } from "../actions";

const fechaHoraBogota = (d: Date): string =>
  new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }).format(d);

export default async function RelacionDetallePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { u, a } = await paginaCM((x) => x.revisar || x.ver);
  const id = enteroUrl((await params).id);
  const sp = await searchParams;
  if (!id) notFound();
  let d;
  try { d = await detalleRelacion(u, id); } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  const r = d.relacion;
  const vigente = r.estado === "VIGENTE";

  return (
    <>
      {sp.ok === "creada" && <div className="alert ok" role="status">Relación {r.consecutivo} creada.</div>}
      <div className="cm-acciones" style={{ marginTop: 0, marginBottom: 12 }}>
        <Link href="/caja-menor/relaciones" className="btn">← Relaciones</Link>
        <a href={`/api/caja-menor/relacion/${r.id}/pdf`} className="btn primary" target="_blank" rel="noopener noreferrer">Descargar PDF</a>
        <a href={`/api/caja-menor/reportes/relacion?id=${r.id}`} className="btn">Descargar Excel</a>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", alignItems: "start", marginBottom: 16 }}>
        <div className="card">
          <div className="chart-head">{r.consecutivo} <span className={`tag ${vigente ? "t-ok" : "t-bad"}`} style={{ marginLeft: 6 }}>{vigente ? "Vigente" : "Anulada"}</span></div>
          <div className="card-body">
            <table className="cm-datos">
              <tbody>
                <tr><th>Periodo</th><td>{fechaCorta(r.desde)} a {fechaCorta(r.hasta)} (fecha del gasto)</td></tr>
                <tr><th>Total</th><td><b><Monto value={r.total} /></b> · {r.nSoportes} soportes</td></tr>
                <tr><th>Creada por</th><td>{r.creadaPor?.nombre ?? "—"} · {fechaHoraBogota(r.createdAt)}</td></tr>
                {r.observacion && <tr><th>Observación</th><td>{r.observacion}</td></tr>}
                {!vigente && <tr><th>Anulada</th><td>{r.anuladaPor?.nombre ?? "—"}{r.anuladaEn ? ` · ${fechaHoraBogota(r.anuladaEn)}` : ""}<br />{r.motivoAnulacion}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="chart-head">Totales por rubro</div>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>Cuenta Siesa</th><th>Rubro</th><th className="r">Soportes</th><th className="r">Valor</th></tr></thead>
              <tbody>
                {d.porRubro.map((x) => (
                  <tr key={`${x.cuentaSiesa}|${x.rubro}`}>
                    <td>{x.cuentaSiesa || "—"}</td><td>{x.rubro}</td><td className="r">{x.nSoportes}</td><td className="r num"><Monto value={x.valor} /></td>
                  </tr>
                ))}
                <tr className="fila-total"><td colSpan={2}>Total</td><td className="r">{r.nSoportes}</td><td className="r num"><Monto value={r.total} /></td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Soportes</div>
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr><th>Fecha</th><th>Colaborador</th><th>Rubro</th><th>Tipo</th><th>Tercero</th><th>Detalle</th><th>Recibo</th><th>Estado</th><th className="r">Valor</th></tr>
            </thead>
            <tbody>
              {d.soportes.map((s) => (
                <tr key={s.soporteId}>
                  <td>{fechaCorta(s.fechaGasto)}</td>
                  <td>{s.titular.nombre}</td>
                  <td>{s.rubro.nombre}</td>
                  <td>{s.tipoEtiqueta}</td>
                  <td>{s.tercero}<div className="cm-nota">{s.terceroDoc}{s.numero ? ` · ${s.numero}` : ""}</div></td>
                  <td>{s.detalle}</td>
                  <td>{s.recibo ? s.recibo.consecutivo : s.archivo ? <a href={`/api/caja-menor/archivo/soporte/${s.soporteId}`} target="_blank" rel="noopener noreferrer">Ver archivo</a> : "—"}</td>
                  <td><EstadoSoporteTag estado={s.estado} /></td>
                  <td className="r num"><Monto value={s.valor} /></td>
                </tr>
              ))}
              <tr className="fila-total"><td colSpan={8}>Total</td><td className="r num"><Monto value={r.total} /></td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {vigente && a.revisar && (
        <div className="card">
          <div className="chart-head">Anular relación</div>
          <div className="card-body">
            <div className="cm-nota" style={{ marginBottom: 8 }}>Conserva el consecutivo y libera los soportes para otra relación o para reversarlos. Queda auditado.</div>
            <FormAccion action={anularRelacionAction} etiqueta="Anular relación" peligro confirmar={`¿Anular la relación ${r.consecutivo}? No se puede deshacer.`} className="cm-inline cm-inline-campos">
              <input type="hidden" name="relacionId" value={r.id} />
              <input name="motivo" placeholder="Motivo (5 a 500 caracteres)" minLength={5} maxLength={500} required style={{ minWidth: 280 }} aria-label="Motivo de la anulación" />
            </FormAccion>
          </div>
        </div>
      )}
    </>
  );
}
