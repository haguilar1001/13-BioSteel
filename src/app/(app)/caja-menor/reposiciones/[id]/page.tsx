// Detalle de una reposición: datos, gastos, comprobante y las acciones que corresponden al estado
// (aprobar / rechazar: Contabilidad; pagar: quien gestiona; anular: según estado). Nadie aprueba lo propio:
// la capa de negocio lo valida y el formulario muestra su mensaje.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorCajaMenor, ETIQUETA_ORIGEN_PAGO, ORIGENES_PAGO, detalleReposicion, hoyBogota, ETIQUETA_TIPO_SOPORTE, type TipoSoporte } from "@/lib/negocio/caja-menor";
import { Monto } from "../../../_components/Monto";
import { enteroUrl, paginaFondos } from "../../_util";
import { fechaCorta } from "../../_fmt";
import { FormAccion } from "../../_components/FormAccion";
import { EstadoReposicionTag, EstadoSoporteTag } from "../../_components/Estados";
import { InputArchivo } from "../../_components/InputArchivo";
import { InputMoneda } from "../../_components/InputMoneda";
import { anularReposicionAction, aprobarReposicionAction, pagarReposicionAction, rechazarReposicionAction } from "../actions";

const fechaHoraBogota = (d: Date): string =>
  new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }).format(d);

export default async function ReposicionDetallePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { u, a } = await paginaFondos();
  const id = enteroUrl((await params).id);
  const sp = await searchParams;
  if (!id) notFound();
  let d;
  try { d = await detalleReposicion(u, id); } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  const r = d.reposicion;
  const contab = a.revisar || a.gestionar;
  const esResponsable = r.titularId === a.titular?.id;
  const puedeAnular = (r.estado === "SOLICITADA" && (contab || esResponsable)) || (r.estado === "APROBADA" && contab);
  const hoy = hoyBogota();

  return (
    <>
      {sp.ok === "solicitada" && <div className="alert ok" role="status">Reposición {r.consecutivo} solicitada: Contabilidad recibirá el aviso.</div>}
      <div className="cm-acciones" style={{ marginTop: 0, marginBottom: 12 }}>
        <Link href="/caja-menor/reposiciones" className="btn">← Reposiciones</Link>
        <Link href={`/caja-menor/fondos/${r.fondo.id}`} className="btn">Ver el fondo</Link>
        <a href={`/api/caja-menor/reportes/reposicion?id=${r.id}`} className="btn">Descargar Excel</a>
        {r.tieneComprobante && <a href={`/api/caja-menor/archivo/reposicion/${r.id}`} className="btn" target="_blank" rel="noopener noreferrer">Ver comprobante de pago</a>}
      </div>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", alignItems: "start", marginBottom: 16 }}>
        <div className="card">
          <div className="chart-head">{r.consecutivo} <span style={{ marginLeft: 6 }}><EstadoReposicionTag estado={r.estado} /></span></div>
          <div className="card-body">
            <table className="cm-datos">
              <tbody>
                <tr><th>Fondo</th><td>{r.fondo.nombre} · {r.fondo.ciudad}{r.fondo.esPrincipal ? " (principal)" : ""}</td></tr>
                <tr><th>Responsable</th><td>{r.fondo.titular.nombre}</td></tr>
                <tr><th>Total</th><td><b><Monto value={r.total} /></b> · {r.nSoportes} gastos</td></tr>
                <tr><th>Solicitada</th><td>{r.solicitadaPor?.nombre ?? "—"} · {fechaHoraBogota(r.solicitadaEn)}</td></tr>
                {r.observacion && <tr><th>Observación</th><td>{r.observacion}</td></tr>}
                {r.aprobadaPor && <tr><th>Aprobada</th><td>{r.aprobadaPor.nombre}{r.aprobadaEn ? ` · ${fechaHoraBogota(r.aprobadaEn)}` : ""}</td></tr>}
                {r.estado === "RECHAZADA" && <tr><th>Rechazada</th><td>{r.rechazadaPor?.nombre ?? "—"}{r.rechazadaEn ? ` · ${fechaHoraBogota(r.rechazadaEn)}` : ""}<br />{r.motivoRechazo}</td></tr>}
                {r.estado === "ANULADA" && <tr><th>Anulada</th><td>{r.anuladaPor?.nombre ?? "—"}{r.anuladaEn ? ` · ${fechaHoraBogota(r.anuladaEn)}` : ""}<br />{r.motivoAnulacion}</td></tr>}
                {r.estado === "PAGADA" && r.fechaPago && (
                  <>
                    <tr><th>Pago</th><td>{fechaCorta(r.fechaPago)} · <b><Monto value={r.valorPagado ?? r.total} /></b></td></tr>
                    <tr><th>Origen</th><td>{ETIQUETA_ORIGEN_PAGO[r.origenPago as keyof typeof ETIQUETA_ORIGEN_PAGO] ?? r.origenPago}</td></tr>
                    <tr><th>Ref. Bink</th><td>{r.refPago ?? "—"}</td></tr>
                    <tr><th>Registró</th><td>{r.pagoPor?.nombre ?? "—"}{r.pagoRegistradoEn ? ` · ${fechaHoraBogota(r.pagoRegistradoEn)}` : ""}</td></tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {(r.estado === "SOLICITADA" && a.revisar) || (r.estado === "APROBADA" && a.gestionar) || puedeAnular ? (
          <div className="card">
            <div className="chart-head">Acciones</div>
            <div className="card-body">
              {r.estado === "SOLICITADA" && a.revisar && (
                <>
                  <div className="cm-nota" style={{ marginBottom: 8 }}>Nadie aprueba la reposición de su propio fondo ni una que solicitó: debe hacerlo otra persona.</div>
                  <FormAccion action={aprobarReposicionAction} etiqueta="Aprobar reposición" confirmar={`¿Aprobar la reposición ${r.consecutivo} por $ ${r.total.toLocaleString("es-CO")}?`}>
                    <input type="hidden" name="reposicionId" value={r.id} />
                  </FormAccion>
                  <div className="subhead">Rechazar</div>
                  <FormAccion action={rechazarReposicionAction} etiqueta="Rechazar" peligro compacto className="cm-inline cm-inline-campos" confirmar="Los gastos quedan libres para otra solicitud. ¿Rechazar?">
                    <input type="hidden" name="reposicionId" value={r.id} />
                    <input name="motivo" placeholder="Motivo (obligatorio)" minLength={5} maxLength={500} required style={{ minWidth: 240 }} aria-label="Motivo del rechazo" />
                  </FormAccion>
                </>
              )}
              {r.estado === "APROBADA" && a.gestionar && (
                <>
                  <div className="subhead" style={{ marginTop: 0 }}>Registrar el pago</div>
                  <FormAccion action={pagarReposicionAction} etiqueta="Registrar pago" confirmar={`¿Registrar el pago de $ ${r.total.toLocaleString("es-CO")} de ${r.consecutivo}?`}>
                    <input type="hidden" name="reposicionId" value={r.id} />
                    <div className="form-grid">
                      <div className="field"><label htmlFor="fechaPago">Fecha del pago</label><input id="fechaPago" name="fechaPago" type="date" max={hoy} defaultValue={hoy} required /></div>
                      <div className="field"><label htmlFor="valor">Valor pagado ($)</label><InputMoneda id="valor" name="valor" defaultValue={r.total} required /><span className="cm-nota">Debe ser igual al total.</span></div>
                      <div className="field">
                        <label htmlFor="origenPago">Origen del pago</label>
                        <select id="origenPago" name="origenPago" defaultValue="CUENTA_BANCARIA">
                          {ORIGENES_PAGO.filter((o) => o !== "TARJETA_MADRE").map((o) => <option key={o} value={o}>{ETIQUETA_ORIGEN_PAGO[o]}</option>)}
                        </select>
                      </div>
                      <div className="field"><label htmlFor="refPago">Referencia Bink (opcional)</label><input id="refPago" name="refPago" maxLength={80} /></div>
                    </div>
                    <div className="field">
                      <label>Comprobante del pago (opcional)</label>
                      <InputArchivo name="comprobante" ayuda="JPG, PNG, WEBP o PDF. Máximo 5 MB." />
                    </div>
                  </FormAccion>
                </>
              )}
              {puedeAnular && (
                <>
                  <div className="subhead">Anular</div>
                  <div className="cm-nota" style={{ marginBottom: 6 }}>Conserva el consecutivo y libera los gastos. Queda auditado.</div>
                  <FormAccion action={anularReposicionAction} etiqueta="Anular reposición" peligro compacto className="cm-inline cm-inline-campos" confirmar={`¿Anular la reposición ${r.consecutivo}? No se puede deshacer.`}>
                    <input type="hidden" name="reposicionId" value={r.id} />
                    <input name="motivo" placeholder="Motivo (obligatorio)" minLength={5} maxLength={500} required style={{ minWidth: 240 }} aria-label="Motivo de la anulación" />
                  </FormAccion>
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div className="card">
        <div className="chart-head">Gastos incluidos</div>
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Rubro</th><th>Tipo</th><th>Tercero</th><th>Detalle</th><th>Estado</th><th className="r">Valor</th></tr></thead>
            <tbody>
              {d.items.map((i) => (
                <tr key={i.soporte.id}>
                  <td>{fechaCorta(i.soporte.fechaGasto.toLocaleDateString("en-CA", { timeZone: "UTC" }))}</td>
                  <td>{i.soporte.rubro.nombre}</td>
                  <td>{ETIQUETA_TIPO_SOPORTE[i.soporte.tipo as TipoSoporte] ?? i.soporte.tipo}</td>
                  <td>{i.soporte.tercero}<div className="cm-nota">{i.soporte.terceroDoc}</div></td>
                  <td>{i.soporte.detalle}</td>
                  <td><EstadoSoporteTag estado={i.soporte.estado} /></td>
                  <td className="r num"><Monto value={i.valor} /></td>
                </tr>
              ))}
              <tr className="fila-total"><td colSpan={6}>Total</td><td className="r num"><Monto value={r.total} /></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
