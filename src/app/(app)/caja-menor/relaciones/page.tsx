// Relaciones de legalización (RL-AAAA-NNN). Contabilidad (revisar) crea y anula; Gerencia (ver) consulta.
// Nueva relación: filtros por querystring (desde, hasta, titular, rubro) → soportes aprobados sin relación.
import Link from "next/link";
import {
  ErrorCajaMenor, MAX_SOPORTES_RELACION, hoyBogota, listarRelaciones, listarRubros, listarTitulares, soportesParaRelacion,
  type SoporteRelacionVista,
} from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { enteroUrl, paginaCM } from "../_util";
import { fechaCorta } from "../_fmt";
import { FormAccion } from "../_components/FormAccion";
import { crearRelacionAction } from "./actions";
import { SeleccionSoportes } from "./_components/SeleccionSoportes";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export default async function RelacionesPage({ searchParams }: { searchParams: Promise<{ nueva?: string; desde?: string; hasta?: string; titularId?: string; rubroId?: string }> }) {
  const { u, a } = await paginaCM((x) => x.revisar || x.ver);
  const sp = await searchParams;
  const hoy = hoyBogota();
  const puedeCrear = a.revisar;
  const nueva = puedeCrear && sp.nueva === "1";

  const relaciones = await listarRelaciones(u);

  let candidatos: SoporteRelacionVista[] | null = null;
  let errorBusqueda: string | null = null;
  const desde = sp.desde && FECHA.test(sp.desde) ? sp.desde : `${hoy.slice(0, 7)}-01`;
  const hasta = sp.hasta && FECHA.test(sp.hasta) ? sp.hasta : hoy;
  const titularId = enteroUrl(sp.titularId);
  const rubroId = enteroUrl(sp.rubroId);
  const [titulares, rubros] = nueva ? await Promise.all([listarTitulares(), listarRubros()]) : [[], []];
  if (nueva && sp.desde) {
    try { candidatos = await soportesParaRelacion(u, { desde, hasta, titularId, rubroId }); }
    catch (e) { if (e instanceof ErrorCajaMenor) errorBusqueda = e.message; else throw e; }
  }

  return (
    <>
      {puedeCrear && !nueva && (
        <div className="cm-acciones" style={{ marginTop: 0, marginBottom: 12 }}>
          <Link href="/caja-menor/relaciones?nueva=1" className="btn primary">Nueva relación</Link>
        </div>
      )}

      {nueva && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="chart-head">Nueva relación de legalización</div>
          <div className="card-body">
            <form method="get" className="toolbar" role="search">
              <input type="hidden" name="nueva" value="1" />
              <label className="flag" htmlFor="rl-desde">Gasto desde</label>
              <input id="rl-desde" type="date" name="desde" defaultValue={desde} max={hoy} className="select" required />
              <label className="flag" htmlFor="rl-hasta">hasta</label>
              <input id="rl-hasta" type="date" name="hasta" defaultValue={hasta} max={hoy} className="select" required />
              <select name="titularId" defaultValue={titularId ?? ""} className="select" aria-label="Colaborador">
                <option value="">Todos los colaboradores</option>
                {titulares.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
              <select name="rubroId" defaultValue={rubroId ?? ""} className="select" aria-label="Rubro">
                <option value="">Todos los rubros</option>
                {rubros.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
              <button type="submit" className="btn primary">Buscar soportes</button>
              <Link href="/caja-menor/relaciones" className="btn">Cancelar</Link>
            </form>
            <div className="cm-nota" style={{ marginTop: 6 }}>Solo soportes aprobados que aún no están en una relación vigente; el filtro usa la fecha del gasto.</div>

            {errorBusqueda && <div className="alert" role="alert" style={{ marginTop: 10 }}>{errorBusqueda}</div>}
            {candidatos && candidatos.length === 0 && <div className="empty">No hay soportes aprobados disponibles para ese filtro.</div>}
            {candidatos && candidatos.length > 0 && (
              <FormAccion action={crearRelacionAction} etiqueta="Crear relación" confirmar="Al crear la relación, sus soportes quedan bloqueados (no se editan ni reversan) hasta que la anule. ¿Crear?" className="cm-rel-form">
                <input type="hidden" name="desde" value={desde} />
                <input type="hidden" name="hasta" value={hasta} />
                <SeleccionSoportes
                  maximo={MAX_SOPORTES_RELACION}
                  soportes={candidatos.map((s) => ({
                    id: s.soporteId, fechaGasto: s.fechaGasto, titular: s.titular.nombre, rubro: s.rubro.nombre,
                    cuentaSiesa: s.rubro.cuentaSiesa, tercero: s.tercero, detalle: s.detalle, valor: s.valor,
                  }))}
                />
                <div className="field" style={{ marginTop: 10 }}>
                  <label htmlFor="rl-obs">Observación (opcional)</label>
                  <input id="rl-obs" name="observacion" maxLength={500} />
                </div>
              </FormAccion>
            )}
          </div>
        </div>
      )}

      <div className="card">
        <div className="chart-head">Relaciones</div>
        {relaciones.length === 0 ? <div className="empty">Aún no hay relaciones de legalización.</div> : (
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr><th>Consecutivo</th><th>Periodo (gasto)</th><th className="r">Total</th><th className="r">Soportes</th><th>Estado</th><th>Creada por</th><th>Creada</th></tr>
              </thead>
              <tbody>
                {relaciones.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/caja-menor/relaciones/${r.id}`}><b>{r.consecutivo}</b></Link></td>
                    <td>{fechaCorta(r.desde)} – {fechaCorta(r.hasta)}</td>
                    <td className="r num"><Monto value={r.total} /></td>
                    <td className="r">{r.nSoportes}</td>
                    <td><span className={`tag ${r.estado === "VIGENTE" ? "t-ok" : "t-bad"}`}>{r.estado === "VIGENTE" ? "Vigente" : "Anulada"}</span></td>
                    <td>{r.creadaPor?.nombre ?? "—"}</td>
                    <td>{fechaCorta(r.createdAt.toLocaleDateString("en-CA", { timeZone: "America/Bogota" }))}</td>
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
