// Detalle de un fondo fijo: tarjeta con semáforo, gastos sin reponer, reposiciones y arqueo.
// El arqueo es una consulta (GET): saldo de la tarjeta según Bink y fecha por querystring.
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ErrorCajaMenor, ETIQUETA_TIPO_SOPORTE, arqueoFondo, arqueoFondoPrincipal, detalleFondo, hoyBogota, pesosDesdeTexto, type ArqueoFondo, type ArqueoPrincipal,
  type TipoSoporte,
} from "@/lib/negocio/caja-menor";
import { Monto } from "../../../_components/Monto";
import { enteroUrl, paginaFondos } from "../../_util";
import { fechaCorta } from "../../_fmt";
import { EstadoReposicionTag, EstadoSoporteTag } from "../../_components/Estados";
import { FondoTarjeta } from "../../_components/FondoTarjeta";
import { InputMoneda } from "../../_components/InputMoneda";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const dia = (d: Date): string => d.toLocaleDateString("en-CA", { timeZone: "UTC" });
const fechaBogota = (d: Date): string => d.toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" });

export default async function FondoDetallePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saldo?: string; fecha?: string }> }) {
  const { u, a } = await paginaFondos();
  const id = enteroUrl((await params).id);
  const sp = await searchParams;
  if (!id) notFound();
  let d;
  try { d = await detalleFondo(u, id); } catch (e) { if (e instanceof ErrorCajaMenor) notFound(); throw e; }
  const f = d.fondo;
  const hoy = hoyBogota();
  const esResponsable = f.titular.id === a.titular?.id;
  const puedeSolicitar = (esResponsable || a.gestionar || a.revisar) && f.saldo.aprobadoSinReposicion > 0;
  const sinReponer = d.gastos.filter((g) => g.estado !== "RECHAZADO" && g.reposicion?.estado !== "PAGADA");

  // Arqueo (solo si se digitó el saldo de la tarjeta).
  const saldoTexto = (sp.saldo ?? "").trim();
  const fecha = sp.fecha && FECHA.test(sp.fecha) ? sp.fecha : hoy;
  let error: string | null = null;
  let ciudad: (ArqueoFondo & { fondo: string }) | null = null;
  let principal: (ArqueoPrincipal & { fondo: string }) | null = null;
  if (saldoTexto) {
    const saldo = pesosDesdeTexto(saldoTexto);
    if (saldo == null) error = "El saldo de la tarjeta debe ser un número entero de pesos.";
    else {
      try {
        if (f.esPrincipal) principal = await arqueoFondoPrincipal(u, { fecha, saldoTarjeta: saldo });
        else ciudad = await arqueoFondo(u, id, { fecha, saldoTarjeta: saldo });
      } catch (e) {
        if (e instanceof ErrorCajaMenor) error = e.message; else throw e;
      }
    }
  }

  return (
    <>
      <div className="cm-acciones cm-fondo-acciones" style={{ marginTop: 0, marginBottom: 12 }}>
        <Link href="/caja-menor/fondos" className="btn">← Fondos</Link>
        {esResponsable && f.activo && <Link href={`/caja-menor/legalizar?fondo=${f.id}`} className="btn primary">Registrar gasto del fondo</Link>}
        {esResponsable && f.activo && <Link href={`/caja-menor/recibo?fondo=${f.id}`} className="btn">Recibo de caja menor</Link>}
        {puedeSolicitar && <Link href={`/caja-menor/reposiciones/nueva?fondo=${f.id}`} className="btn primary">Solicitar reposición</Link>}
      </div>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start", marginBottom: 16 }}>
        <FondoTarjeta fondo={f} />
        <div className="card">
          <div className="chart-head">Ciclo actual</div>
          <div className="card-body">
            <table className="cm-datos">
              <tbody>
                <tr><th>Ciclo</th><td>{f.ciclo + 1} (desde {fechaCorta(f.inicioCiclo)})</td></tr>
                <tr><th>En revisión</th><td><Monto value={f.saldo.enRevision} /></td></tr>
                <tr><th>Aprobado sin reponer</th><td><Monto value={f.saldo.aprobadoSinReposicion} /></td></tr>
                <tr><th>En reposición</th><td><Monto value={f.saldo.enReposicion} /></td></tr>
                <tr><th>Repuesto</th><td><Monto value={f.saldo.repuesto} /></td></tr>
              </tbody>
            </table>
            {f.esPrincipal && <div className="cm-nota" style={{ marginTop: 8 }}>Fondo principal (tarjeta madre): su disponible descuenta también los anticipos pendientes por legalizar y lo legalizado que la empresa aún no repone. Las reposiciones de los fondos de ciudad salen de la cuenta bancaria y no lo afectan.</div>}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Gastos sin reponer</div>
        {sinReponer.length === 0 ? <div className="empty">No hay gastos sin reponer.</div> : (
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>Fecha</th><th>Rubro</th><th>Tipo</th><th>Tercero</th><th>Detalle</th><th>Estado</th><th>Reposición</th><th className="r">Valor</th></tr></thead>
              <tbody>
                {sinReponer.map((g) => (
                  <tr key={g.id}>
                    <td>{fechaCorta(dia(g.fechaGasto))}</td>
                    <td>{g.rubro.nombre}</td>
                    <td>{ETIQUETA_TIPO_SOPORTE[g.tipo as TipoSoporte] ?? g.tipo}</td>
                    <td>{g.tercero}</td>
                    <td>{g.detalle}</td>
                    <td><EstadoSoporteTag estado={g.estado} /></td>
                    <td>{g.reposicion ? <Link href={`/caja-menor/reposiciones/${g.reposicion.id}`}>{g.reposicion.consecutivo}</Link> : "—"}</td>
                    <td className="r num"><Monto value={g.valor} /></td>
                  </tr>
                ))}
                <tr className="fila-total"><td colSpan={7}>Total</td><td className="r num"><Monto value={sinReponer.reduce((s, g) => s + g.valor, 0)} /></td></tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Reposiciones</div>
        {d.reposiciones.length === 0 ? <div className="empty">Este fondo aún no tiene reposiciones.</div> : (
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>Consecutivo</th><th>Solicitada</th><th className="r">Total</th><th className="r">Gastos</th><th>Estado</th><th>Pagada</th></tr></thead>
              <tbody>
                {d.reposiciones.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/caja-menor/reposiciones/${r.id}`}><b>{r.consecutivo}</b></Link></td>
                    <td>{fechaBogota(r.solicitadaEn)}</td>
                    <td className="r num"><Monto value={r.total} /></td>
                    <td className="r">{r.nSoportes}</td>
                    <td><EstadoReposicionTag estado={r.estado} /></td>
                    <td>{r.fechaPago ? fechaCorta(r.fechaPago) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="chart-head">Arqueo del fondo</div>
        <div className="card-body">
          <div className="cm-nota" style={{ marginBottom: 8 }}>
            {f.esPrincipal
              ? "Monto = saldo de la tarjeta madre + anticipos pendientes por legalizar + lo legalizado aún no repuesto + gastos directos no repuestos."
              : "Monto = saldo de la tarjeta del fondo + gastos sin reponer (en revisión, aprobados y en reposición)."}
          </div>
          <form method="get" className="cm-inline cm-inline-campos" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="ar-saldo">Saldo de la tarjeta según Bink ($)</label>
              <InputMoneda id="ar-saldo" name="saldo" defaultValue={saldoTexto} required />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="ar-fecha">Fecha del arqueo</label>
              <input id="ar-fecha" name="fecha" type="date" max={hoy} defaultValue={fecha} required />
            </div>
            <button type="submit" className="btn primary">Hacer arqueo</button>
          </form>
          {error && <div className="alert" role="alert" style={{ marginTop: 10 }}>{error}</div>}
          {ciudad && (
            <Resultado
              corte={ciudad.corte} monto={ciudad.monto} total={ciudad.totalCuentas} dif={ciudad.diferencia} cuadra={ciudad.cuadra}
              terminos={[["Saldo de la tarjeta", ciudad.saldoTarjeta], ["Gastos en revisión", ciudad.enRevision], ["Aprobados sin reponer", ciudad.aprobadoSinReposicion], ["En reposición", ciudad.enReposicion]]}
            />
          )}
          {principal && (
            <Resultado
              corte={principal.corte} monto={principal.monto} total={principal.totalCuentas} dif={principal.diferencia} cuadra={principal.cuadra}
              terminos={[
                ["Saldo tarjeta madre", principal.saldoTarjeta], ["Anticipos pendientes por legalizar", principal.anticiposPendientes],
                ["Legalizado sin reponer", principal.anticiposLegalizadosNoRepuestos], ["Gastos directos aprobados sin reponer", principal.gastosDirectosNoRepuestos],
                ["Gastos directos en revisión", principal.gastosDirectosEnRevision],
              ]}
            />
          )}
        </div>
      </div>
    </>
  );
}

function Resultado({ corte, monto, total, dif, cuadra, terminos }: { corte: string; monto: number; total: number; dif: number; cuadra: boolean; terminos: [string, number][] }) {
  return (
    <>
      <div className="subhead">Arqueo al {fechaCorta(corte)}</div>
      <div className="cm-fondo-arqueo">
        {terminos.map(([t, v], i) => <div key={t}><span>{i > 0 ? "+ " : ""}{t}</span><b><Monto value={v} /></b></div>)}
        <div><span>= Total de las cuentas</span><b><Monto value={total} /></b></div>
        <div><span>Monto del fondo</span><b><Monto value={monto} /></b></div>
        <div className={cuadra ? "cm-fondo-dif-ok" : "cm-fondo-dif-mal"}>
          <span>Diferencia (sobrante +, faltante −)</span><b><Monto value={dif} /></b>
          <span className={`tag ${cuadra ? "t-ok" : "t-bad"}`}>{cuadra ? "Cuadra" : dif > 0 ? "Sobrante" : "Faltante"}</span>
        </div>
      </div>
    </>
  );
}
