// Detalle de una transferencia: del titular dueño, o de cualquiera si el usuario ve todo.
// La autorización la hace detalleTransferencia (mismo mensaje si no existe o es ajena).
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatFecha, formatFechaHora } from "@/lib/format";
import { ETIQUETA_TIPO_SOPORTE, ErrorCajaMenor, detalleTransferencia, type TipoSoporte } from "@/lib/negocio/caja-menor";
import { Monto } from "../../../_components/Monto";
import { conciliarReintegroAction, eliminarReintegroAction, reversarAction } from "../../actions";
import { enteroUrl, paginaCM } from "../../_util";
import { fechaCorta } from "../../_fmt";
import { FormAccion } from "../../_components/FormAccion";
import { EstadoSoporteTag, EstadoTransferenciaTag } from "../../_components/Estados";

export default async function TransferenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { u, a } = await paginaCM();
  const id = enteroUrl((await params).id);
  if (!id) notFound();

  let d;
  try { d = await detalleTransferencia(u, id); } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  const t = d.transferencia;
  const esPropia = a.titular?.id === t.titularId;
  const volver = esPropia || !a.ver ? "/caja-menor" : `/caja-menor/colaborador/${t.titularId}`;

  return (
    <>
      <div style={{ marginBottom: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Link href={volver} className="btn">← Volver</Link>
        {a.gestionar && <Link href={`/caja-menor/registro?editar=${t.id}`} className="btn">Editar transferencia</Link>}
        {esPropia && t.saldos.comprometido > 0 && <Link href={`/caja-menor/legalizar?transferencia=${t.id}`} className="btn primary">Legalizar</Link>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">{t.consecutivo} · {t.titular} <EstadoTransferenciaTag estado={t.estado} /></div>
        <div className="card-body">
          <div className="form-grid">
            <div><div className="subhead">Fecha</div>{fechaCorta(t.fecha)}</div>
            <div><div className="subhead">Concepto</div>{t.concepto}</div>
            <div><div className="subhead">Referencia Bink</div>{t.refBink ?? "—"}</div>
            <div><div className="subhead">Origen</div>{t.origen === "SALDO_INICIAL" ? "Saldo inicial" : t.origen === "EXTRACTO" ? "Extracto" : "Registro manual"}</div>
            <div><div className="subhead">Vence</div>{fechaCorta(t.fechaVencimiento)} ({t.diasParaVencer >= 0 ? `faltan ${t.diasParaVencer} d` : `vencida hace ${-t.diasParaVencer} d`})</div>
            <div><div className="subhead">Comprobante</div>{t.tieneComprobante ? <a href={`/api/caja-menor/archivo/transferencia/${t.id}`} target="_blank" rel="noopener noreferrer">Ver comprobante</a> : "—"}</div>
          </div>
          <div className="kpis k5" style={{ marginTop: 12 }}>
            <div className="kpi"><div className="klabel">Valor</div><div className="kval"><Monto value={t.saldos.valor} /></div></div>
            <div className="kpi k-ok"><div className="klabel">Aprobado</div><div className="kval"><Monto value={t.saldos.aprobado} /></div></div>
            <div className="kpi"><div className="klabel">En revisión</div><div className="kval"><Monto value={t.saldos.enRevision} /></div></div>
            <div className="kpi"><div className="klabel">Reintegrado</div><div className="kval"><Monto value={t.saldos.reintegrado} /></div></div>
            <div className="kpi k-w"><div className="klabel">Saldo</div><div className="kval"><Monto value={t.saldos.contable} /></div></div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Soportes aplicados</div>
        {d.soportes.length === 0 ? <div className="empty">Aún no tiene soportes.</div> : (
          <div className="cm-lista" style={{ padding: 12 }}>
            {d.soportes.map((s) => {
              const aplicado = s.aplicaciones.find((x) => x.transferencia.id === t.id)?.valor ?? 0;
              return (
                <div key={s.id} className="cm-item">
                  <div className="cm-fila"><b>{s.tercero}</b><EstadoSoporteTag estado={s.estado} /></div>
                  <div className="cm-fila">
                    <span className="cm-nota">{formatFecha(s.fechaGasto)} · {ETIQUETA_TIPO_SOPORTE[s.tipo as TipoSoporte] ?? s.tipo} · {s.rubro.nombre}{s.numero ? ` · Nº ${s.numero}` : ""}</span>
                    <span className="num">Aplicado <b><Monto value={aplicado} /></b> de <Monto value={s.valor} /></span>
                  </div>
                  <div className="cm-nota">{s.detalle}</div>
                  {s.aprobContabilidadEn && <div className="cm-nota">Contabilidad: {s.aprobContabilidadPor?.nombre ?? "—"} · {formatFechaHora(s.aprobContabilidadEn)}</div>}
                  {s.aprobGerenciaEn && <div className="cm-nota">Gerencia: {s.aprobGerenciaPor?.nombre ?? "—"} · {formatFechaHora(s.aprobGerenciaEn)}</div>}
                  {s.estado === "RECHAZADO" && <div className="cm-error">Rechazado{s.rechazadoPor ? ` por ${s.rechazadoPor.nombre}` : ""}: {s.motivoRechazo}</div>}
                  <div className="cm-fila" style={{ justifyContent: "flex-start", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                    {s.archivo && <a className="btn cm-compacto" href={`/api/caja-menor/archivo/soporte/${s.id}`} target="_blank" rel="noopener noreferrer">Ver archivo</a>}
                    {esPropia && s.estado === "EN_REVISION" && <Link className="btn cm-compacto" href={`/caja-menor/legalizar?soporte=${s.id}`}>Editar</Link>}
                  </div>
                  {a.revisar && s.estado === "APROBADO" && (
                    <FormAccion action={reversarAction} etiqueta="Reversar aprobación" peligro compacto confirmar="¿Reversar este soporte? Vuelve a revisión y pierde sus aprobaciones." className="cm-inline">
                      <input type="hidden" name="soporteId" value={s.id} />
                      <input name="motivo" placeholder="Motivo del reverso" minLength={5} maxLength={500} required />
                    </FormAccion>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="chart-head">Reintegros</div>
        {d.reintegros.length === 0 ? <div className="empty">Sin reintegros.</div> : (
          <div className="cm-lista" style={{ padding: 12 }}>
            {d.reintegros.map((r) => (
              <div key={r.id} className="cm-item">
                <div className="cm-fila">
                  <span>{formatFecha(r.fecha)}{r.referencia ? ` · ${r.referencia}` : ""}</span>
                  <span className="num"><b><Monto value={r.valor} /></b> {r.conciliado ? <span className="tag t-ok">Conciliado</span> : <span className="tag t-w1">Sin conciliar</span>}</span>
                </div>
                <div className="cm-fila" style={{ justifyContent: "flex-start", gap: 8, flexWrap: "wrap" }}>
                  {r.comprobante && <a className="btn cm-compacto" href={`/api/caja-menor/archivo/reintegro/${r.id}`} target="_blank" rel="noopener noreferrer">Ver comprobante</a>}
                </div>
                {a.gestionar && (
                  <div className="cm-acciones">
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
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
