// Tablero de caja menor (Contabilidad y Gerencia): KPIs y saldos por colaborador. Filtros por querystring.
import Link from "next/link";
import { ESTADOS_TRANSFERENCIA, ETIQUETA_ESTADO, listarTitulares, tableroCajaMenor, type EstadoTransferencia } from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { enteroUrl, paginaCM } from "../_util";
import { fechaCorta } from "../_fmt";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export default async function TableroPage({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; titularId?: string; estado?: string }> }) {
  const { u } = await paginaCM((x) => x.ver);
  const sp = await searchParams;
  const desde = sp.desde && FECHA.test(sp.desde) ? sp.desde : undefined;
  const hasta = sp.hasta && FECHA.test(sp.hasta) ? sp.hasta : undefined;
  const titularId = enteroUrl(sp.titularId);
  const estado = ESTADOS_TRANSFERENCIA.find((e) => e === sp.estado) as EstadoTransferencia | undefined;

  const [t, titulares] = await Promise.all([tableroCajaMenor(u, { desde, hasta, titularId, estado }), listarTitulares()]);
  const k = t.kpis;
  const qs = new URLSearchParams();
  if (desde) qs.set("desde", desde);
  if (hasta) qs.set("hasta", hasta);
  if (estado) qs.set("estado", estado);
  const sufijo = qs.size ? `?${qs.toString()}` : "";
  const filtrado = !!(desde || hasta || titularId || estado);

  return (
    <>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="card-body">
          <form method="get" className="toolbar" role="search">
            <label className="flag">Desde</label>
            <input type="date" name="desde" defaultValue={desde ?? ""} className="select" />
            <label className="flag">Hasta</label>
            <input type="date" name="hasta" defaultValue={hasta ?? ""} className="select" />
            <select name="titularId" defaultValue={titularId ?? ""} className="select" aria-label="Colaborador">
              <option value="">Todos los colaboradores</option>
              {titulares.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
            <select name="estado" defaultValue={estado ?? ""} className="select" aria-label="Estado">
              <option value="">Todos los estados</option>
              {ESTADOS_TRANSFERENCIA.map((e) => <option key={e} value={e}>{ETIQUETA_ESTADO[e]}</option>)}
            </select>
            <button type="submit" className="btn primary">Filtrar</button>
            {filtrado && <Link href="/caja-menor/tablero" className="btn">Limpiar</Link>}
          </form>
          <div className="cm-nota" style={{ marginTop: 6 }}>Filtra por la fecha de la transferencia. Saldos al {fechaCorta(t.hoy)} · plazo {t.config.plazoDias} días.</div>
        </div>
      </div>

      <div className="kpis k6">
        <div className="kpi"><div className="klabel">Transferido</div><div className="kval"><Monto value={k.transferido} /></div><div className="ksub">{k.nTransferencias} transferencias</div></div>
        <div className="kpi k-ok"><div className="klabel">Legalizado</div><div className="kval"><Monto value={k.legalizado} /></div><div className="ksub">aprobado</div></div>
        <div className="kpi"><div className="klabel">Reintegrado</div><div className="kval"><Monto value={k.reintegrado} /></div></div>
        <div className="kpi k-w"><div className="klabel">Pendiente</div><div className="kval"><Monto value={k.pendiente} /></div><div className="ksub">saldo contable</div></div>
        <div className={`kpi ${k.nVencidas > 0 ? "k-bad" : "k-ok"}`}><div className="klabel">Vencido</div><div className="kval"><Monto value={k.vencido} /></div><div className="ksub">{k.nVencidas} transferencias</div></div>
        <div className="kpi"><div className="klabel">En revisión</div><div className="kval"><Monto value={k.enRevision} /></div><div className="ksub">{k.soportesEnRevision} soportes{k.soportesSobreTopeSinGerencia > 0 ? ` · ${k.soportesSobreTopeSinGerencia} sin Gerencia` : ""}</div></div>
      </div>

      <div className="card">
        <div className="chart-head">Por colaborador</div>
        {t.filas.length === 0 ? <div className="empty">Sin movimientos para este filtro.</div> : (
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Colaborador</th><th className="r">Transferido</th><th className="r">Legalizado</th><th className="r">Reintegrado</th>
                  <th className="r">Saldo</th><th>Más antigua sin legalizar</th><th className="r">Vencidas</th>
                </tr>
              </thead>
              <tbody>
                {t.filas.map((f) => (
                  <tr key={f.titularId}>
                    <td>
                      <Link href={`/caja-menor/colaborador/${f.titularId}${sufijo}`}><b>{f.nombre}</b></Link>
                      {f.esTarjetaMadre && <span className="tag t-blue" style={{ marginLeft: 6 }}>Tarjeta madre</span>}
                    </td>
                    <td className="r num"><Monto value={f.transferido} /></td>
                    <td className="r num"><Monto value={f.legalizadoAprobado} /></td>
                    <td className="r num"><Monto value={f.reintegrado} /></td>
                    <td className="r num"><b><Monto value={f.saldoContable} /></b></td>
                    <td>{f.masAntiguaSinLegalizar ? <>{f.masAntiguaSinLegalizar.consecutivo} · {fechaCorta(f.masAntiguaSinLegalizar.fecha)} ({f.masAntiguaSinLegalizar.dias} d)</> : "—"}</td>
                    <td className="r">{f.nVencidas > 0 ? <span className="tag t-bad">{f.nVencidas}</span> : "0"}</td>
                  </tr>
                ))}
                <tr className="fila-total">
                  <td>Total</td>
                  <td className="r num"><Monto value={k.transferido} /></td>
                  <td className="r num"><Monto value={k.legalizado} /></td>
                  <td className="r num"><Monto value={k.reintegrado} /></td>
                  <td className="r num"><Monto value={k.pendiente} /></td>
                  <td></td>
                  <td className="r">{k.nVencidas}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
