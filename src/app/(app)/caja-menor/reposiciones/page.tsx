// Reposiciones de fondos fijos (RP-AAAA-NNN). Contabilidad y Gerencia ven todas; la responsable, las de sus fondos.
// Filtros por querystring (estado y fondo). El resumen cuenta lo que espera aprobación y pago.
import Link from "next/link";
import {
  ESTADOS_REPOSICION, ETIQUETA_ESTADO_REPOSICION, listarFondos, listarReposiciones, type EstadoReposicion,
} from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { enteroUrl, paginaFondos } from "../_util";
import { EstadoReposicionTag } from "../_components/Estados";

const fechaBogota = (d: Date): string => d.toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" });
const fechaPagoCorta = (s: string): string => s.split("-").reverse().join("/");

export default async function ReposicionesPage({ searchParams }: { searchParams: Promise<{ estado?: string; fondoId?: string }> }) {
  const { u } = await paginaFondos();
  const sp = await searchParams;
  const estado = ESTADOS_REPOSICION.find((e) => e === sp.estado) as EstadoReposicion | undefined;
  const fondoId = enteroUrl(sp.fondoId);

  const [todas, fondos] = await Promise.all([listarReposiciones(u), listarFondos(u, { incluirInactivos: true })]);
  const lista = todas.filter((r) => (!estado || r.estado === estado) && (!fondoId || r.fondo.id === fondoId));
  const porAprobar = todas.filter((r) => r.estado === "SOLICITADA");
  const porPagar = todas.filter((r) => r.estado === "APROBADA");
  const suma = (l: typeof todas) => l.reduce((s, r) => s + r.total, 0);

  return (
    <>
      <div className="kpis" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        <div className={`kpi ${porAprobar.length ? "k-w" : ""}`}><div className="klabel">Por aprobar</div><div className="kval"><Monto value={suma(porAprobar)} /></div><div className="ksub">{porAprobar.length} reposiciones</div></div>
        <div className={`kpi ${porPagar.length ? "k-w" : ""}`}><div className="klabel">Por pagar</div><div className="kval"><Monto value={suma(porPagar)} /></div><div className="ksub">{porPagar.length} reposiciones</div></div>
        <div className="kpi k-ok"><div className="klabel">Pagadas</div><div className="kval"><Monto value={suma(todas.filter((r) => r.estado === "PAGADA"))} /></div><div className="ksub">{todas.filter((r) => r.estado === "PAGADA").length} reposiciones</div></div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="card-body">
          <form method="get" className="toolbar" role="search">
            <select name="estado" defaultValue={estado ?? ""} className="select" aria-label="Estado">
              <option value="">Todos los estados</option>
              {ESTADOS_REPOSICION.map((e) => <option key={e} value={e}>{ETIQUETA_ESTADO_REPOSICION[e]}</option>)}
            </select>
            <select name="fondoId" defaultValue={fondoId ?? ""} className="select" aria-label="Fondo">
              <option value="">Todos los fondos</option>
              {fondos.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
            </select>
            <button type="submit" className="btn primary">Filtrar</button>
            {(estado || fondoId) && <Link href="/caja-menor/reposiciones" className="btn">Limpiar</Link>}
          </form>
        </div>
      </div>

      <div className="card">
        <div className="chart-head">Reposiciones</div>
        {lista.length === 0 ? <div className="empty">No hay reposiciones para este filtro.</div> : (
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>Consecutivo</th><th>Fondo</th><th className="r">Total</th><th className="r">Gastos</th><th>Estado</th><th>Solicitada</th><th>Pagada</th></tr></thead>
              <tbody>
                {lista.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/caja-menor/reposiciones/${r.id}`}><b>{r.consecutivo}</b></Link></td>
                    <td>{r.fondo.nombre}<div className="cm-nota">{r.fondo.titular.nombre}</div></td>
                    <td className="r num"><Monto value={r.total} /></td>
                    <td className="r">{r.nSoportes}</td>
                    <td><EstadoReposicionTag estado={r.estado} /></td>
                    <td>{fechaBogota(r.solicitadaEn)}<div className="cm-nota">{r.solicitadaPor?.nombre ?? ""}</div></td>
                    <td>{r.fechaPago ? fechaPagoCorta(r.fechaPago) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
