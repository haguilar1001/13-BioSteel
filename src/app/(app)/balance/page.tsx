// ==========================================================
// Balance (Estado de Situación Financiera) CONSOLIDADO — saldo mes a mes
// por sección (Activo / Pasivo / Patrimonio).
// Fuente: BalanceConsolidado (hoja "CONSOLIDADO BALANCE" del Excel de
// Estados Financieros, el mismo que trae el PyG). Ver importar-balance-excel.ts.
// ==========================================================
import { Fragment } from "react";
import { requirePermiso } from "@/server/auth-context";
import { formatCOP, formatPorcentaje, formatNumero } from "@/lib/format";
import { Monto } from "../_components/Monto";
import { EstadosFinNav } from "../_components/EstadosFinNav";
import { listarBalance, type BalanceMes, type Seccion } from "@/lib/negocio/balance";
import { MESES_LABEL } from "@/lib/negocio/flujo";
import { Sparkline } from "../_components/charts/Sparkline";

const ANIO = 2026;

const SECCIONES: { clave: Seccion; titulo: string }[] = [
  { clave: "activo", titulo: "ACTIVO" },
  { clave: "pasivo", titulo: "PASIVO" },
  { clave: "patrimonio", titulo: "PATRIMONIO" },
];

export default async function BalancePage({
  searchParams,
}: {
  searchParams: Promise<{ meses?: string; vista?: string }>;
}) {
  await requirePermiso("cxp.view");

  const meses = await listarBalance(ANIO);

  if (meses.length === 0) {
    return (
      <>
        <div className="page-head">
          <div>
            <div className="eyebrow">Contabilidad · Estados Financieros</div>
            <h1>Balance (Estado de Situación Financiera)</h1>
          </div>
        </div>
        <EstadosFinNav />
        <div className="card"><div className="card-body">
          <div className="empty">
            Aún no hay Balances cargados. Sube el Excel de <b>Estados Financieros</b> en <code>Cargar archivos</code>
            {" "}(trae la hoja <code>CONSOLIDADO BALANCE</code>) o corre <code>npm run db:balance-excel</code>.
          </div>
        </div></div>
      </>
    );
  }

  // Filtro (multi-mes) y vista.
  const sp = await searchParams;
  const disponibles = meses.map((m) => m.mes);
  const pedidos = (sp.meses ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && disponibles.includes(n));
  const seleccion = pedidos.length ? [...new Set(pedidos)].sort((a, b) => a - b) : disponibles;
  const mesesSel = meses.filter((m) => seleccion.includes(m.mes));
  const vertical = sp.vista === "vertical";
  const ultimo = meses[meses.length - 1]!;
  // "Acumulado" de un balance = saldo AL CIERRE (el del último mes del período
  // seleccionado). No se suman los meses: los saldos ya son acumulativos por
  // naturaleza y sumarlos no tendría sentido contable.
  const ultimoSel = mesesSel[mesesSel.length - 1]!;

  // Href de los controles (conserva vista/meses).
  const qs = (mm: number[], v: boolean) => {
    const p = new URLSearchParams();
    if (mm.length && mm.length < disponibles.length) p.set("meses", mm.join(","));
    if (v) p.set("vista", "vertical");
    const s = p.toString();
    return s ? `/balance?${s}` : "/balance";
  };
  const hrefMes = (mes: number) => {
    const set = new Set(seleccion);
    if (set.has(mes)) set.delete(mes); else set.add(mes);
    const arr = [...set].sort((a, b) => a - b);
    return qs(arr.length ? arr : disponibles, vertical);
  };

  // Para cada sección, la plantilla de renglones es el mes con más líneas
  // (todos los meses comparten la misma estructura de la hoja). Alineamos por
  // índice y leemos el valor de cada mes en esa misma posición.
  const plantilla = (sec: Seccion) =>
    mesesSel.reduce((best, m) => (m.secciones[sec].length > best.secciones[sec].length ? m : best), mesesSel[0]!).secciones[sec];
  const valorEn = (m: BalanceMes, sec: Seccion, idx: number) => m.secciones[sec][idx]?.valor ?? 0;
  // Análisis vertical: cada renglón como % del Total Activo de esa columna.
  const vpct = (valor: number, base: number) => (base > 0 ? formatPorcentaje((valor / base) * 100) : "—");

  const trendActivo = meses.map((m) => m.totalActivo);
  const trendPasivo = meses.map((m) => m.totalPasivo);
  const trendPatr = meses.map((m) => m.totalPatrimonio);
  const trendUtil = meses.map((m) => m.utilidadEjercicio);
  const trendRazon = meses.map((m) => m.razonCorriente);
  const trendEndeud = meses.map((m) => m.endeudamiento);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Contabilidad · Estados Financieros</div>
          <h1>Balance (Estado de Situación Financiera)</h1>
          <p>Saldo al cierre · {MESES_LABEL[meses[0]!.mes]}–{MESES_LABEL[ultimo.mes]} {ANIO} · consolidado</p>
        </div>
      </div>

      <EstadosFinNav />

      {/* KPIs del último mes cargado */}
      <div className="kpis" style={{ marginBottom: 12 }}>
        <div className="kpi kc">
          <div className="klabel">Total Activo</div>
          <div className="kval num"><Monto value={ultimo.totalActivo} /></div>
          <div className="ksub"><Sparkline data={trendActivo} width={120} /> <span className="flag">{MESES_LABEL[ultimo.mes]}</span></div>
        </div>
        <div className="kpi kc">
          <div className="klabel">Total Pasivo</div>
          <div className="kval num"><Monto value={ultimo.totalPasivo} /></div>
          <div className="ksub"><Sparkline data={trendPasivo} color="var(--egreso)" width={120} /> <span className="flag">endeud. {formatPorcentaje(ultimo.endeudamiento)}</span></div>
        </div>
        <div className="kpi kc k-ok">
          <div className="klabel">Total Patrimonio</div>
          <div className="kval num"><Monto value={ultimo.totalPatrimonio} /></div>
          <div className="ksub"><Sparkline data={trendPatr} color="var(--ok)" width={120} /></div>
        </div>
        <div className={`kpi kc ${ultimo.utilidadEjercicio >= 0 ? "k-ok" : "k-bad"}`}>
          <div className="klabel">Utilidad del Ejercicio</div>
          <div className="kval num"><Monto value={ultimo.utilidadEjercicio} /></div>
          <div className="ksub"><Sparkline data={trendUtil} color="var(--ok)" width={120} /></div>
        </div>
      </div>

      {/* Tabla del Balance mes a mes */}
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="chart-head">
          Balance · mes a mes
          <span className="hact">{vertical ? "análisis vertical · % del total activo" : "valores en COP"}</span>
        </div>

        {/* Filtros: meses (multi) + vista */}
        <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--line)", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <span className="flag" style={{ fontWeight: 700 }}>Meses:</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {meses.map((m) => {
              const activo = seleccion.includes(m.mes);
              return <a key={m.mes} href={hrefMes(m.mes)} className={`mes-chip${activo ? " on" : ""}`}>{MESES_LABEL[m.mes]}</a>;
            })}
          </div>
          <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
            <a href={qs(seleccion, false)} className={`btn${!vertical ? " primary" : ""}`}>Valores $</a>
            <a href={qs(seleccion, true)} className={`btn${vertical ? " primary" : ""}`}>% Vertical</a>
          </div>
        </div>

        <div className="tbl-wrap">
          <table className="tabla-fit">
            <thead>
              <tr>
                <th style={{ minWidth: 240 }}>Concepto</th>
                {mesesSel.map((m) => <th key={m.mes} className="r">{MESES_LABEL[m.mes]}</th>)}
                <th className="r" style={{ background: "var(--brand-tint)" }} title={`Saldo al cierre de ${MESES_LABEL[ultimoSel.mes]} ${ANIO}`}>Acumulado</th>
              </tr>
            </thead>
            <tbody>
              {SECCIONES.map(({ clave, titulo }) => {
                const lineas = plantilla(clave);
                return (
                  <Fragment key={clave}>
                    <tr className="fila-total" style={{ background: "var(--brand-tint)" }}>
                      <td style={{ fontWeight: 900, letterSpacing: ".04em" }} colSpan={2 + mesesSel.length}>{titulo}</td>
                    </tr>
                    {lineas.map((ln, idx) => {
                      const vAcc = valorEn(ultimoSel, clave, idx);
                      return (
                      <tr key={`${clave}-${idx}`} className={ln.total ? "fila-total" : undefined}>
                        <td style={{ fontWeight: ln.total ? 800 : 500, paddingLeft: ln.total ? 10 : 20 }}>{ln.cuenta}</td>
                        {mesesSel.map((m) => {
                          const v = valorEn(m, clave, idx);
                          return (
                            <td key={m.mes} className="r num" style={{ fontWeight: ln.total ? 800 : undefined, color: v < 0 ? "var(--egreso)" : undefined }}>
                              {vertical ? vpct(v, m.totalActivo) : formatCOP(v)}
                            </td>
                          );
                        })}
                        <td className="r num" style={{ background: "var(--brand-tint)", fontWeight: ln.total ? 800 : 700, color: vAcc < 0 ? "var(--egreso)" : undefined }}>
                          {vertical ? vpct(vAcc, ultimoSel.totalActivo) : formatCOP(vAcc)}
                        </td>
                      </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Indicadores derivados */}
      <div className="card">
        <div className="chart-head">🧮 Indicadores del balance <span className="hact">{MESES_LABEL[ultimo.mes]} {ANIO}</span></div>
        <div className="card-body">
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <div className="flag">Razón corriente (activo corr. / pasivo corr.)</div>
              <div className="num" style={{ fontSize: 20, fontWeight: 800 }}>{formatNumero(ultimo.razonCorriente)}</div>
              <Sparkline data={trendRazon} color="var(--brand)" width={160} height={36} />
            </div>
            <div>
              <div className="flag">Nivel de endeudamiento (pasivo / activo)</div>
              <div className="num" style={{ fontSize: 20, fontWeight: 800 }}>{formatPorcentaje(ultimo.endeudamiento)}</div>
              <Sparkline data={trendEndeud} color="var(--egreso)" width={160} height={36} />
            </div>
            <div>
              <div className="flag">Capital de trabajo (activo corr. − pasivo corr.)</div>
              <div className="num" style={{ fontSize: 20, fontWeight: 800 }}><Monto value={ultimo.activoCorriente - ultimo.pasivoCorriente} /></div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
