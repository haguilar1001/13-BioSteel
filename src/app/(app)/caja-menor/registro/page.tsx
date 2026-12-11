// Registro manual (Contabilidad): transferencias, saldo inicial, reintegros a nombre de un titular,
// edición de transferencias y conciliación/eliminación de reintegros. (Fase 1: sin cargue de extracto.)
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatFecha } from "@/lib/format";
import { ErrorCajaMenor, detalleTransferencia, hoyBogota, listarReintegros, listarTitulares, titularesActivos } from "@/lib/negocio/caja-menor";
import { cargarTransferencias } from "@/lib/negocio/caja-menor/acceso";
import { Monto } from "../../_components/Monto";
import {
  conciliarReintegroAction, editarTransferenciaAction, eliminarReintegroAction, reintegroGestionAction, registrarTransferenciaAction, saldoInicialAction,
} from "../actions";
import { enteroUrl, paginaCM } from "../_util";
import { fechaCorta, pesos } from "../_fmt";
import { FormAccion } from "../_components/FormAccion";
import { InputArchivo } from "../_components/InputArchivo";
import { InputMoneda } from "../_components/InputMoneda";
import { EstadoTransferenciaTag } from "../_components/Estados";

export default async function RegistroPage({ searchParams }: { searchParams: Promise<{ editar?: string; ok?: string }> }) {
  const { u } = await paginaCM((x) => x.gestionar);
  const sp = await searchParams;
  const hoy = hoyBogota();
  const editarId = enteroUrl(sp.editar);

  const [activos, todosTitulares, todas, reintegros] = await Promise.all([
    titularesActivos(), listarTitulares(), cargarTransferencias({}), listarReintegros(u, {}),
  ]);
  const nombre = new Map(todosTitulares.map((t) => [t.id, t.nombre]));

  let edicion;
  if (editarId) {
    try { edicion = (await detalleTransferencia(u, editarId)).transferencia; } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  }
  const conSaldo = todas.filter((t) => t.saldos.comprometido > 0);
  const recientes = [...todas].reverse().slice(0, 15);

  return (
    <>
      {sp.ok === "editada" && <div className="alert ok" role="status">Transferencia actualizada.</div>}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", alignItems: "start", marginBottom: 16 }}>
        {edicion ? (
          <div className="card">
            <div className="chart-head">Editar {edicion.consecutivo}</div>
            <FormAccion action={editarTransferenciaAction} etiqueta="Guardar cambios" className="card-body">
              <input type="hidden" name="transferenciaId" value={edicion.id} />
              <div className="field">
                <label htmlFor="e-titular">Titular</label>
                <select id="e-titular" name="titularId" defaultValue={edicion.titularId} required>
                  {todosTitulares.map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.activo ? "" : " (inactivo)"}</option>)}
                </select>
              </div>
              <div className="form-grid">
                <div className="field"><label htmlFor="e-fecha">Fecha</label><input id="e-fecha" name="fecha" type="date" max={hoy} defaultValue={edicion.fecha} required /></div>
                <div className="field"><label htmlFor="e-valor">Valor ($)</label><InputMoneda id="e-valor" name="valor" defaultValue={edicion.valor} required /></div>
              </div>
              <div className="field"><label htmlFor="e-ref">Referencia Bink (opcional)</label><input id="e-ref" name="refBink" defaultValue={edicion.refBink ?? ""} maxLength={40} /></div>
              <div className="field"><label htmlFor="e-concepto">Concepto</label><input id="e-concepto" name="concepto" defaultValue={edicion.concepto} maxLength={200} required /></div>
              <div className="field">
                <label>Reemplazar comprobante (opcional)</label>
                <InputArchivo name="comprobante" ayuda={edicion.tieneComprobante ? "Ya tiene comprobante; suba otro solo para reemplazarlo." : undefined} />
              </div>
              <Link href="/caja-menor/registro" className="btn" style={{ marginLeft: 8 }}>Cancelar</Link>
            </FormAccion>
          </div>
        ) : (
          <div className="card">
            <div className="chart-head">Registrar transferencia</div>
            <FormAccion action={registrarTransferenciaAction} etiqueta="Registrar transferencia" limpiar className="card-body">
              <div className="field">
                <label htmlFor="t-titular">Titular</label>
                <select id="t-titular" name="titularId" defaultValue="" required>
                  <option value="" disabled>Seleccione…</option>
                  {activos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                </select>
              </div>
              <div className="form-grid">
                <div className="field"><label htmlFor="t-fecha">Fecha</label><input id="t-fecha" name="fecha" type="date" max={hoy} defaultValue={hoy} required /></div>
                <div className="field"><label htmlFor="t-valor">Valor ($)</label><InputMoneda id="t-valor" name="valor" placeholder="500.000" required /></div>
              </div>
              <div className="field"><label htmlFor="t-ref">Referencia Bink (opcional)</label><input id="t-ref" name="refBink" maxLength={40} /></div>
              <div className="field"><label htmlFor="t-concepto">Concepto</label><input id="t-concepto" name="concepto" maxLength={200} required /></div>
              <div className="field"><label>Comprobante (opcional)</label><InputArchivo name="comprobante" /></div>
            </FormAccion>
          </div>
        )}

        <div className="card">
          <div className="chart-head">Saldo inicial</div>
          <FormAccion action={saldoInicialAction} etiqueta="Registrar saldo inicial" limpiar className="card-body">
            <div className="cm-nota" style={{ marginBottom: 8 }}>Una sola vez por titular: el saldo que tenía en su tarjeta al corte. Queda como una transferencia más, para legalizar o reintegrar.</div>
            <div className="field">
              <label htmlFor="s-titular">Titular</label>
              <select id="s-titular" name="titularId" defaultValue="" required>
                <option value="" disabled>Seleccione…</option>
                {activos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </div>
            <div className="form-grid">
              <div className="field"><label htmlFor="s-fecha">Fecha del corte</label><input id="s-fecha" name="fecha" type="date" max={hoy} defaultValue="2026-10-31" required /></div>
              <div className="field"><label htmlFor="s-valor">Valor ($)</label><InputMoneda id="s-valor" name="valor" required /></div>
            </div>
            <div className="field"><label htmlFor="s-concepto">Concepto</label><input id="s-concepto" name="concepto" defaultValue="Saldo inicial al 31-oct-2026" maxLength={200} /></div>
          </FormAccion>
        </div>

        <div className="card">
          <div className="chart-head">Reintegro a nombre de un titular</div>
          <FormAccion action={reintegroGestionAction} etiqueta="Registrar reintegro" limpiar className="card-body">
            <div className="field">
              <label htmlFor="r-destino">Transferencia a la que se abona</label>
              <select id="r-destino" name="destino" defaultValue="" required>
                <option value="" disabled>Seleccione…</option>
                {conSaldo.map((t) => (
                  <option key={t.id} value={`${t.titularId}:${t.id}`}>{nombre.get(t.titularId) ?? "?"} · {t.consecutivo} · saldo {pesos(t.saldos.comprometido)}</option>
                ))}
              </select>
            </div>
            <div className="form-grid">
              <div className="field"><label htmlFor="r-fecha">Fecha</label><input id="r-fecha" name="fecha" type="date" max={hoy} defaultValue={hoy} required /></div>
              <div className="field"><label htmlFor="r-valor">Valor ($)</label><InputMoneda id="r-valor" name="valor" required /></div>
            </div>
            <div className="field"><label htmlFor="r-ref">Referencia (opcional)</label><input id="r-ref" name="referencia" maxLength={80} /></div>
            <div className="field"><label>Comprobante (opcional)</label><InputArchivo name="comprobante" /></div>
          </FormAccion>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Últimas transferencias</div>
        {recientes.length === 0 ? <div className="empty">Aún no hay transferencias.</div> : (
          <div className="tbl-wrap"><table>
            <thead><tr><th>Consecutivo</th><th>Titular</th><th>Fecha</th><th>Concepto</th><th className="r">Valor</th><th className="r">Saldo</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {recientes.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/caja-menor/transferencia/${t.id}`}><b>{t.consecutivo}</b></Link></td>
                  <td>{nombre.get(t.titularId) ?? "?"}</td>
                  <td>{fechaCorta(t.fecha)}</td>
                  <td style={{ whiteSpace: "normal" }}>{t.concepto}</td>
                  <td className="r num"><Monto value={t.valor} /></td>
                  <td className="r num"><Monto value={t.saldos.contable} /></td>
                  <td><EstadoTransferenciaTag estado={t.estado} /></td>
                  <td><Link href={`/caja-menor/registro?editar=${t.id}`} className="btn cm-compacto">Editar</Link></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <div className="chart-head">Reintegros · conciliación</div>
        {reintegros.length === 0 ? <div className="empty">Sin reintegros.</div> : (
          <div className="cm-lista" style={{ padding: 12 }}>
            {reintegros.slice(0, 40).map((r) => (
              <div key={r.id} className="cm-item">
                <div className="cm-fila">
                  <span><b>{r.titular.nombre}</b> · {r.transferencia.consecutivo} · {formatFecha(r.fecha)}{r.referencia ? ` · ${r.referencia}` : ""}</span>
                  <span className="num"><b><Monto value={r.valor} /></b> {r.conciliado ? <span className="tag t-ok">Conciliado</span> : <span className="tag t-w1">Sin conciliar</span>}</span>
                </div>
                <div className="cm-acciones">
                  {r.comprobante && <a className="btn cm-compacto" href={`/api/caja-menor/archivo/reintegro/${r.id}`} target="_blank" rel="noopener noreferrer">Comprobante</a>}
                  <FormAccion action={conciliarReintegroAction} etiqueta={r.conciliado ? "Desconciliar" : "Marcar conciliado"} compacto className="cm-inline">
                    <input type="hidden" name="reintegroId" value={r.id} />
                    <input type="hidden" name="conciliado" value={r.conciliado ? "0" : "1"} />
                  </FormAccion>
                  {!r.conciliado && (
                    <FormAccion action={eliminarReintegroAction} etiqueta="Eliminar" peligro compacto confirmar="¿Eliminar este reintegro?" className="cm-inline">
                      <input type="hidden" name="reintegroId" value={r.id} />
                      <input name="motivo" placeholder="Motivo" minLength={5} maxLength={500} required />
                    </FormAccion>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
