// Vista de un colaborador (clic en el tablero): sus transferencias, soportes y reintegros.
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatFecha } from "@/lib/format";
import {
  ESTADOS_TRANSFERENCIA, ETIQUETA_ESTADO, ETIQUETA_TIPO_SOPORTE, ErrorCajaMenor, listarReintegros, soportesDeTitular,
  transferenciasDeColaborador, type EstadoTransferencia, type TipoSoporte,
} from "@/lib/negocio/caja-menor";
import { Monto } from "../../../_components/Monto";
import { enteroUrl, paginaCM } from "../../_util";
import { fechaCorta } from "../../_fmt";
import { EstadoSoporteTag, EstadoTransferenciaTag } from "../../_components/Estados";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export default async function ColaboradorPage({
  params, searchParams,
}: { params: Promise<{ titularId: string }>; searchParams: Promise<{ desde?: string; hasta?: string; estado?: string }> }) {
  const { u } = await paginaCM((x) => x.ver);
  const titularId = enteroUrl((await params).titularId);
  if (!titularId) notFound();
  const sp = await searchParams;
  const desde = sp.desde && FECHA.test(sp.desde) ? sp.desde : undefined;
  const hasta = sp.hasta && FECHA.test(sp.hasta) ? sp.hasta : undefined;
  const estado = ESTADOS_TRANSFERENCIA.find((e) => e === sp.estado) as EstadoTransferencia | undefined;

  let datos;
  try { datos = await transferenciasDeColaborador(u, titularId, { desde, hasta, estado }); } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  const [soportes, reintegros] = await Promise.all([soportesDeTitular(u, titularId), listarReintegros(u, { titularId })]);
  const r = datos.resumen;

  return (
    <>
      <div style={{ marginBottom: 12 }}><Link href="/caja-menor/tablero" className="btn">← Tablero</Link></div>
      <h2 style={{ marginBottom: 8 }}>{datos.titular.nombre}</h2>
      <div className="cm-nota" style={{ marginBottom: 8 }}>
        Filtros del tablero: {desde ? `desde ${fechaCorta(desde)} ` : ""}{hasta ? `hasta ${fechaCorta(hasta)} ` : ""}{estado ? `estado ${ETIQUETA_ESTADO[estado]}` : ""}
        {!desde && !hasta && !estado && "ninguno"}. Los soportes y reintegros se listan completos.
      </div>
      <div className="kpis k5">
        <div className="kpi"><div className="klabel">Transferido</div><div className="kval"><Monto value={r.transferido} /></div></div>
        <div className="kpi k-ok"><div className="klabel">Legalizado</div><div className="kval"><Monto value={r.legalizadoAprobado} /></div></div>
        <div className="kpi"><div className="klabel">Reintegrado</div><div className="kval"><Monto value={r.reintegrado} /></div></div>
        <div className="kpi k-w"><div className="klabel">Saldo</div><div className="kval"><Monto value={r.saldoContable} /></div></div>
        <div className={`kpi ${r.nVencidas > 0 ? "k-bad" : "k-ok"}`}><div className="klabel">Vencidas</div><div className="kval">{r.nVencidas}</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Transferencias</div>
        {datos.transferencias.length === 0 ? <div className="empty">Sin transferencias.</div> : (
          <div className="tbl-wrap"><table>
            <thead><tr><th>Consecutivo</th><th>Fecha</th><th>Concepto</th><th className="r">Valor</th><th className="r">Saldo</th><th>Estado</th></tr></thead>
            <tbody>
              {datos.transferencias.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/caja-menor/transferencia/${t.id}`}><b>{t.consecutivo}</b></Link></td>
                  <td>{fechaCorta(t.fecha)}</td>
                  <td style={{ whiteSpace: "normal" }}>{t.concepto}</td>
                  <td className="r num"><Monto value={t.valor} /></td>
                  <td className="r num"><Monto value={t.saldos.contable} /></td>
                  <td><EstadoTransferenciaTag estado={t.estado} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Soportes</div>
        {soportes.length === 0 ? <div className="empty">Sin soportes.</div> : (
          <div className="tbl-wrap"><table>
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Rubro</th><th>Tercero</th><th className="r">Valor</th><th>Estado</th><th>Archivo</th></tr></thead>
            <tbody>
              {soportes.map((s) => (
                <tr key={s.id}>
                  <td>{formatFecha(s.fechaGasto)}</td>
                  <td>{ETIQUETA_TIPO_SOPORTE[s.tipo as TipoSoporte] ?? s.tipo}</td>
                  <td>{s.rubro.nombre}</td>
                  <td>{s.tercero}</td>
                  <td className="r num"><Monto value={s.valor} /></td>
                  <td><EstadoSoporteTag estado={s.estado} />{s.estado === "RECHAZADO" && s.motivoRechazo ? <div className="cm-nota" style={{ whiteSpace: "normal" }}>{s.motivoRechazo}</div> : null}</td>
                  <td>{s.archivo ? <a href={`/api/caja-menor/archivo/soporte/${s.id}`} target="_blank" rel="noopener noreferrer">Ver</a> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <div className="chart-head">Reintegros</div>
        {reintegros.length === 0 ? <div className="empty">Sin reintegros.</div> : (
          <div className="tbl-wrap"><table>
            <thead><tr><th>Fecha</th><th>Transferencia</th><th>Referencia</th><th className="r">Valor</th><th>Conciliado</th></tr></thead>
            <tbody>
              {reintegros.map((x) => (
                <tr key={x.id}>
                  <td>{formatFecha(x.fecha)}</td><td>{x.transferencia.consecutivo}</td><td>{x.referencia ?? "—"}</td>
                  <td className="r num"><Monto value={x.valor} /></td>
                  <td>{x.conciliado ? <span className="tag t-ok">Sí</span> : <span className="tag t-w1">Pendiente</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
