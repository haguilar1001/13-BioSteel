// Reportes de caja menor (cajamenor.ver): arqueo, conciliación del mes, gasto por rubro y antigüedad de saldos.
// Cada reporte tiene su formulario: "Ver en pantalla" (querystring `rep`) o "Excel" (/api/caja-menor/reportes/…).
// La relación de legalización se descarga desde el detalle de cada relación.
import {
  ErrorCajaMenor, RANGOS_ANTIGUEDAD, etiquetaMes, etiquetaPeriodo, hoyBogota, listarFondos, listarTitulares, pesosDesdeTexto,
  reporteAntiguedad, reporteArqueo, reporteConciliacion, reporteGastoRubro,
  type Antiguedad, type Arqueo, type Conciliacion, type GastoRubro,
} from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { enteroUrl, paginaCM } from "../_util";
import { fechaCorta } from "../_fmt";
import { InputMoneda } from "../_components/InputMoneda";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-\d{2}$/;
const API = "/api/caja-menor/reportes";

type SP = { rep?: string; corte?: string; saldoTarjetaMadre?: string; mes?: string; desde?: string; hasta?: string; agrupar?: string; titularId?: string; fondoId?: string };

export default async function ReportesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { u } = await paginaCM((x) => x.ver);
  const sp = await searchParams;
  const hoy = hoyBogota();
  const corte = sp.corte && FECHA.test(sp.corte) ? sp.corte : hoy;
  const mes = sp.mes && MES.test(sp.mes) ? sp.mes : hoy.slice(0, 7);
  const desde = sp.desde && FECHA.test(sp.desde) ? sp.desde : `${hoy.slice(0, 4)}-01-01`;
  const hasta = sp.hasta && FECHA.test(sp.hasta) ? sp.hasta : hoy;
  const agrupar = sp.agrupar === "anio" ? "anio" : "mes";
  const titularId = enteroUrl(sp.titularId);
  const fondoId = enteroUrl(sp.fondoId);
  const saldoTexto = (sp.saldoTarjetaMadre ?? "").trim();
  const saldoMadre = saldoTexto ? pesosDesdeTexto(saldoTexto) : null;

  const [titulares, fondos] = await Promise.all([listarTitulares(), listarFondos(u, { incluirInactivos: true })]);

  let error: string | null = null;
  let arqueo: Arqueo | null = null;
  let conciliacion: Conciliacion | null = null;
  let gasto: GastoRubro | null = null;
  let antig: Antiguedad | null = null;
  try {
    if (sp.rep === "arqueo") arqueo = await reporteArqueo(u, { corte, saldoTarjetaMadre: saldoMadre });
    else if (sp.rep === "conciliacion") conciliacion = await reporteConciliacion(u, { mes });
    else if (sp.rep === "gasto-rubro") gasto = await reporteGastoRubro(u, { desde, hasta, agrupar, titularId, fondoId });
    else if (sp.rep === "antiguedad") antig = await reporteAntiguedad(u, { corte });
    if (sp.rep === "arqueo" && saldoTexto && saldoMadre == null) error = "El saldo de la tarjeta madre debe ser un número entero de pesos (se ignoró).";
  } catch (e) {
    if (e instanceof ErrorCajaMenor) error = e.message; else throw e;
  }

  const Botones = ({ tipo, pdf }: { tipo: string; pdf?: boolean }) => (
    <div className="cm-acciones" style={{ marginTop: 10 }}>
      <button type="submit" className="btn primary">Ver en pantalla</button>
      <button type="submit" formAction={`${API}/${tipo}`} className="btn">Excel</button>
      {pdf && <button type="submit" formAction={`${API}/${tipo}`} name="formato" value="pdf" className="btn">PDF</button>}
    </div>
  );

  return (
    <>
      {error && <div className="alert" role="alert">{error}</div>}

      <div className="cm-rep-grid">
        <form method="get" action="/caja-menor/reportes" className="card cm-rep-form">
          <input type="hidden" name="rep" value="arqueo" />
          <div className="chart-head">Arqueo a una fecha</div>
          <div className="card-body">
            <div className="cm-nota">Saldo pendiente (contable) por colaborador y total por legalizar.</div>
            <div className="field"><label htmlFor="a-corte">Fecha de corte</label><input id="a-corte" type="date" name="corte" defaultValue={corte} max={hoy} required /></div>
            <div className="field">
              <label htmlFor="a-saldo">Saldo de la tarjeta madre (opcional, $)</label>
              <InputMoneda id="a-saldo" name="saldoTarjetaMadre" defaultValue={saldoTexto} placeholder="Según Bink, no está en el sistema" />
            </div>
            <Botones tipo="arqueo" />
          </div>
        </form>

        <form method="get" action="/caja-menor/reportes" className="card cm-rep-form">
          <input type="hidden" name="rep" value="conciliacion" />
          <div className="chart-head">Conciliación del mes</div>
          <div className="card-body">
            <div className="cm-nota">Transferencias y reintegros registrados en el mes con su estado. Aún sin extracto: se concilia contra lo registrado.</div>
            <div className="field"><label htmlFor="c-mes">Mes</label><input id="c-mes" type="month" name="mes" defaultValue={mes} max={hoy.slice(0, 7)} required /></div>
            <Botones tipo="conciliacion" />
          </div>
        </form>

        <form method="get" action="/caja-menor/reportes" className="card cm-rep-form">
          <input type="hidden" name="rep" value="gasto-rubro" />
          <div className="chart-head">Gasto por rubro</div>
          <div className="card-body">
            <div className="cm-nota">Soportes aprobados, por fecha del gasto.</div>
            <div className="form-grid">
              <div className="field"><label htmlFor="g-desde">Desde</label><input id="g-desde" type="date" name="desde" defaultValue={desde} required /></div>
              <div className="field"><label htmlFor="g-hasta">Hasta</label><input id="g-hasta" type="date" name="hasta" defaultValue={hasta} max={hoy} required /></div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="g-agr">Agrupar por</label>
                <select id="g-agr" name="agrupar" defaultValue={agrupar}><option value="mes">Mes</option><option value="anio">Año</option></select>
              </div>
              <div className="field">
                <label htmlFor="g-tit">Colaborador</label>
                <select id="g-tit" name="titularId" defaultValue={titularId ?? ""}>
                  <option value="">Todos</option>
                  {titulares.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="g-fondo">Fondo fijo</label>
              <select id="g-fondo" name="fondoId" defaultValue={fondoId ?? ""}>
                <option value="">Todos (anticipos y fondos)</option>
                {fondos.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
              </select>
            </div>
            <Botones tipo="gasto-rubro" pdf />
          </div>
        </form>

        <form method="get" action="/caja-menor/reportes" className="card cm-rep-form">
          <input type="hidden" name="rep" value="antiguedad" />
          <div className="chart-head">Antigüedad de saldos</div>
          <div className="card-body">
            <div className="cm-nota">Pendientes por colaborador en 0–8, 9–15, 16–30 y más de 30 días desde la transferencia.</div>
            <div className="field"><label htmlFor="n-corte">Fecha de corte</label><input id="n-corte" type="date" name="corte" defaultValue={corte} max={hoy} required /></div>
            <Botones tipo="antiguedad" />
          </div>
        </form>
      </div>
      <div className="cm-nota" style={{ margin: "4px 0 16px" }}>La relación de legalización se descarga (PDF y Excel) desde el detalle de cada relación, en la pestaña Relaciones.</div>

      {arqueo && <VistaArqueo a={arqueo} />}
      {conciliacion && <VistaConciliacion c={conciliacion} />}
      {gasto && <VistaGasto g={gasto} />}
      {antig && <VistaAntiguedad a={antig} />}
    </>
  );
}

function VistaArqueo({ a }: { a: Arqueo }) {
  return (
    <div className="card">
      <div className="chart-head">Arqueo al {fechaCorta(a.corte)}</div>
      <div className="kpis k6" style={{ padding: "0 12px" }}>
        <div className="kpi k-w"><div className="klabel">Total por legalizar</div><div className="kval"><Monto value={a.totales.saldo} /></div><div className="ksub">saldo contable</div></div>
        <div className="kpi"><div className="klabel">Tarjeta madre (sistema)</div><div className="kval"><Monto value={a.saldoTarjetaMadreSistema} /></div></div>
        {a.saldoTarjetaMadreDigitado != null && a.diferencia != null && (
          <>
            <div className="kpi"><div className="klabel">Tarjeta madre (digitado)</div><div className="kval"><Monto value={a.saldoTarjetaMadreDigitado} /></div></div>
            <div className={`kpi ${a.diferencia === 0 ? "k-ok" : "k-bad"}`}><div className="klabel">Diferencia</div><div className="kval"><Monto value={a.diferencia} /></div><div className="ksub">digitado − sistema</div></div>
          </>
        )}
      </div>
      {a.filas.length === 0 ? <div className="empty">Sin transferencias a esa fecha.</div> : (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>Colaborador</th><th className="r">Transferencias</th><th className="r">Transferido</th><th className="r">Legalizado</th><th className="r">Reintegrado</th><th className="r">Saldo pendiente</th></tr></thead>
            <tbody>
              {a.filas.map((f) => (
                <tr key={f.titularId}>
                  <td><b>{f.nombre}</b>{f.esTarjetaMadre && <span className="tag t-blue" style={{ marginLeft: 6 }}>Tarjeta madre</span>}</td>
                  <td className="r">{f.nTransferencias}</td>
                  <td className="r num"><Monto value={f.transferido} /></td>
                  <td className="r num"><Monto value={f.legalizado} /></td>
                  <td className="r num"><Monto value={f.reintegrado} /></td>
                  <td className="r num"><b><Monto value={f.saldo} /></b></td>
                </tr>
              ))}
              <tr className="fila-total">
                <td>Total por legalizar</td><td className="r">{a.filas.reduce((s, f) => s + f.nTransferencias, 0)}</td>
                <td className="r num"><Monto value={a.totales.transferido} /></td><td className="r num"><Monto value={a.totales.legalizado} /></td>
                <td className="r num"><Monto value={a.totales.reintegrado} /></td><td className="r num"><Monto value={a.totales.saldo} /></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="cm-nota" style={{ padding: "6px 12px 10px" }}>Diferencia = saldo digitado de la tarjeta madre − saldo del sistema de los titulares marcados como tarjeta madre.</div>
    </div>
  );
}

function VistaConciliacion({ c }: { c: Conciliacion }) {
  const r = c.resumen;
  return (
    <div className="card">
      <div className="chart-head">Conciliación de {etiquetaMes(c.mes)}</div>
      <div className="kpis k6" style={{ padding: "0 12px" }}>
        <div className="kpi"><div className="klabel">Transferido</div><div className="kval"><Monto value={r.transferido} /></div></div>
        <div className="kpi"><div className="klabel">Reintegrado</div><div className="kval"><Monto value={r.reintegrado} /></div></div>
        <div className={`kpi ${r.nSinConciliar ? "k-w" : "k-ok"}`}><div className="klabel">Sin conciliar</div><div className="kval">{r.nSinConciliar}</div><div className="ksub"><Monto value={r.valorSinConciliar} /></div></div>
      </div>
      {c.movimientos.length === 0 ? <div className="empty">Sin movimientos registrados en el mes.</div> : (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Consecutivo</th><th>Colaborador</th><th className="r">Valor</th><th className="r">Legalizado</th><th className="r">Reintegrado</th><th className="r">Saldo</th><th>Estado</th><th>Conciliación</th></tr></thead>
            <tbody>
              {c.movimientos.map((m, i) => (
                <tr key={`${m.tipo}-${m.consecutivo}-${i}`}>
                  <td>{fechaCorta(m.fecha)}</td><td>{m.tipo}</td><td>{m.consecutivo}</td><td>{m.titular}</td>
                  <td className="r num"><Monto value={m.valor} /></td><td className="r num"><Monto value={m.legalizado} /></td>
                  <td className="r num"><Monto value={m.reintegrado} /></td><td className="r num"><Monto value={m.saldo} /></td>
                  <td>{m.estado}</td>
                  <td><span className={`tag ${m.conciliacion === "Conciliado" ? "t-ok" : m.conciliacion === "Sin conciliar" ? "t-w1" : "t-blue"}`}>{m.conciliacion}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function VistaGasto({ g }: { g: GastoRubro }) {
  return (
    <div className="card">
      <div className="chart-head">Gasto por rubro · {fechaCorta(g.desde)} a {fechaCorta(g.hasta)}</div>
      {g.filas.length === 0 ? <div className="empty">Sin soportes aprobados en el periodo.</div> : (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr><th>Rubro</th><th>Cuenta Siesa</th>{g.periodos.map((p) => <th key={p} className="r">{etiquetaPeriodo(p)}</th>)}<th className="r">Total</th><th className="r">Soportes</th></tr>
            </thead>
            <tbody>
              {g.filas.map((f) => (
                <tr key={`${f.cuentaSiesa}|${f.rubro}`}>
                  <td>{f.rubro}</td><td>{f.cuentaSiesa || "—"}</td>
                  {g.periodos.map((p) => <td key={p} className="r num">{f.porPeriodo[p] ? <Monto value={f.porPeriodo[p]} /> : "—"}</td>)}
                  <td className="r num"><b><Monto value={f.total} /></b></td><td className="r">{f.nSoportes}</td>
                </tr>
              ))}
              <tr className="fila-total">
                <td colSpan={2}>Total</td>
                {g.periodos.map((p) => <td key={p} className="r num"><Monto value={g.totalPorPeriodo[p] ?? 0} /></td>)}
                <td className="r num"><Monto value={g.total} /></td><td className="r">{g.nSoportes}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function VistaAntiguedad({ a }: { a: Antiguedad }) {
  return (
    <div className="card">
      <div className="chart-head">Antigüedad de saldos al {fechaCorta(a.corte)}</div>
      {a.filas.length === 0 ? <div className="empty">Sin saldos pendientes a esa fecha.</div> : (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>Colaborador</th>{RANGOS_ANTIGUEDAD.map((r) => <th key={r} className="r">{r}</th>)}<th className="r">Total</th><th className="r">Más antigua (días)</th></tr></thead>
            <tbody>
              {a.filas.map((f) => (
                <tr key={f.titularId}>
                  <td><b>{f.nombre}</b></td>
                  {f.rangos.map((v, i) => <td key={i} className={`r num${i === 3 && v > 0 ? " cm-rep-alerta" : ""}`}>{v ? <Monto value={v} /> : "—"}</td>)}
                  <td className="r num"><b><Monto value={f.total} /></b></td><td className="r">{f.maxDias}</td>
                </tr>
              ))}
              <tr className="fila-total">
                <td>Total</td>
                {a.totales.rangos.map((v, i) => <td key={i} className="r num"><Monto value={v} /></td>)}
                <td className="r num"><Monto value={a.totales.total} /></td><td></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
