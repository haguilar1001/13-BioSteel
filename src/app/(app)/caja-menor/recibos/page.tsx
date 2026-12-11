// Recibos de caja menor. El colaborador ve los suyos; Contabilidad y Gerencia, todos
// (listarRecibos decide el alcance). Filtros por GET: fecha, número, estado y titular.
import Link from "next/link";
import { formatFecha } from "@/lib/format";
import { listarRecibos, listarTitulares, type EstadoSoporte, type FiltrosRecibos } from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { paginaCM } from "../_util";
import { fechaCorta } from "../_fmt";
import { EstadoSoporteTag } from "../_components/Estados";

type Sp = { desde?: string; hasta?: string; numero?: string; estado?: string; estadoSoporte?: string; titular?: string };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export default async function RecibosPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const { u, a } = await paginaCM();
  const sp = await searchParams;
  const verTodo = a.ver || a.gestionar || a.revisar || a.aprobarTope;

  const f: FiltrosRecibos = {};
  if (sp.desde && FECHA.test(sp.desde)) f.desde = sp.desde;
  if (sp.hasta && FECHA.test(sp.hasta)) f.hasta = sp.hasta;
  if (sp.numero?.trim()) f.numero = sp.numero.trim();
  if (sp.estado === "VIGENTE" || sp.estado === "ANULADO") f.estado = sp.estado;
  if (sp.estadoSoporte === "EN_REVISION" || sp.estadoSoporte === "APROBADO" || sp.estadoSoporte === "RECHAZADO") f.estadoSoporte = sp.estadoSoporte as EstadoSoporte;
  if (verTodo && sp.titular && /^\d{1,9}$/.test(sp.titular)) f.titularId = Number(sp.titular);

  const [recibos, titulares] = await Promise.all([listarRecibos(u, f), verTodo ? listarTitulares() : Promise.resolve([])]);

  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {a.propia && <Link href="/caja-menor/recibo" className="btn primary">Nuevo recibo de caja menor</Link>}
        <Link href="/caja-menor" className="btn">Volver</Link>
      </div>
      <div className="card">
        <div className="chart-head">Recibos de caja menor</div>
        <form method="get" className="cm-recibo-filtros">
          <div className="field"><label htmlFor="desde">Desde</label><input id="desde" name="desde" type="date" defaultValue={sp.desde ?? ""} /></div>
          <div className="field"><label htmlFor="hasta">Hasta</label><input id="hasta" name="hasta" type="date" defaultValue={sp.hasta ?? ""} /></div>
          <div className="field"><label htmlFor="numero">Número</label><input id="numero" name="numero" placeholder="RCM-000042" defaultValue={sp.numero ?? ""} /></div>
          {verTodo && (
            <div className="field">
              <label htmlFor="titular">Colaborador</label>
              <select id="titular" name="titular" defaultValue={sp.titular ?? ""}>
                <option value="">Todos</option>
                {titulares.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="estadoSoporte">Revisión</label>
            <select id="estadoSoporte" name="estadoSoporte" defaultValue={sp.estadoSoporte ?? ""}>
              <option value="">Todas</option><option value="EN_REVISION">En revisión</option><option value="APROBADO">Aprobado</option><option value="RECHAZADO">Rechazado</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="estado">Recibo</label>
            <select id="estado" name="estado" defaultValue={sp.estado ?? ""}>
              <option value="">Todos</option><option value="VIGENTE">Vigente</option><option value="ANULADO">Anulado</option>
            </select>
          </div>
          <button type="submit" className="btn primary">Filtrar</button>
          <Link href="/caja-menor/recibos" className="btn">Limpiar</Link>
        </form>
        {recibos.length === 0 ? <div className="empty">No hay recibos con esos filtros.</div> : (
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr><th>Número</th><th>Fecha</th>{verTodo && <th>Colaborador</th>}<th>Pagado a</th><th>Rubro</th><th className="r">Valor</th><th>Estado</th><th /></tr>
              </thead>
              <tbody>
                {recibos.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/caja-menor/recibos/${r.id}`}><b>{r.consecutivo}</b></Link></td>
                    <td>{fechaCorta(r.fecha)}</td>
                    {verTodo && <td>{r.soporte.titular.nombre}</td>}
                    <td>{r.pagadoA}</td>
                    <td>{r.soporte.rubro.nombre}</td>
                    <td className="r num"><Monto value={r.valor} /></td>
                    <td>
                      {r.estado === "ANULADO" ? <span className="tag t-bad">Anulado</span> : <EstadoSoporteTag estado={r.soporte.estado} />}
                      {r.soporte.sobreTope && r.estado === "VIGENTE" && <span className="cm-nota"> · sobre el tope</span>}
                    </td>
                    <td><a className="btn cm-compacto" href={`/api/caja-menor/recibo/${r.id}/pdf`}>PDF</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {recibos.length >= 1000 && <div className="cm-nota" style={{ padding: 12 }}>Se muestran los 1.000 más recientes: use los filtros para acotar.</div>}
      </div>
    </>
  );
}
