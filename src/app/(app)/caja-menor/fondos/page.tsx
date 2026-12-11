// Fondos fijos: tarjetas con semáforo. Contabilidad y Gerencia ven todos; la responsable, solo el suyo.
import Link from "next/link";
import { listarFondos } from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { paginaFondos } from "../_util";
import { FondoTarjeta } from "../_components/FondoTarjeta";

export default async function FondosPage() {
  const { u, a } = await paginaFondos();
  const fondos = await listarFondos(u);
  const todos = fondos.length > 1;
  const suma = (f: (x: (typeof fondos)[number]) => number) => fondos.reduce((s, x) => s + f(x), 0);

  return (
    <>
      {todos && (
        <div className="kpis k5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
          <div className="kpi"><div className="klabel">Monto de los fondos</div><div className="kval"><Monto value={suma((f) => f.monto)} /></div><div className="ksub">{fondos.length} fondos</div></div>
          <div className="kpi k-w"><div className="klabel">Gastado sin reponer</div><div className="kval"><Monto value={suma((f) => f.saldo.gastadoNoRepuesto)} /></div></div>
          <div className="kpi"><div className="klabel">Listo para reponer</div><div className="kval"><Monto value={suma((f) => f.saldo.aprobadoSinReposicion)} /></div><div className="ksub">aprobado sin reposición</div></div>
          <div className={`kpi ${fondos.some((f) => f.saldo.semaforo !== "OK") ? "k-bad" : "k-ok"}`}><div className="klabel">En aviso o agotados</div><div className="kval">{fondos.filter((f) => f.saldo.semaforo !== "OK").length}</div></div>
        </div>
      )}
      {fondos.length === 0 ? (
        <div className="card"><div className="card-body">
          <div className="empty">No hay fondos fijos configurados.</div>
          {a.configurar && <Link href="/caja-menor/configuracion" className="btn primary">Ir a Configuración</Link>}
        </div></div>
      ) : (
        <div className="cm-fondo-grid">
          {fondos.map((f) => <FondoTarjeta key={f.id} fondo={f} href={`/caja-menor/fondos/${f.id}`} />)}
        </div>
      )}
    </>
  );
}
