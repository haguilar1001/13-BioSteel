// Tarjeta de un fondo fijo: disponible, barra de consumo con el umbral y semáforo.
// Componente de servidor; con `href` toda la tarjeta es un enlace.
import Link from "next/link";
import { ETIQUETA_SEMAFORO, type FondoVista, type Semaforo } from "@/lib/negocio/caja-menor";
import { pesos } from "../_fmt";

export const CLASE_SEMAFORO: Record<Semaforo, string> = { OK: "t-ok", AVISO: "t-w1", AGOTADO: "t-bad" };
const MOD: Record<Semaforo, string> = { OK: "", AVISO: " cm-fondo-aviso", AGOTADO: " cm-fondo-agotado" };

export function SemaforoTag({ semaforo }: { semaforo: Semaforo }) {
  return <span className={`tag ${CLASE_SEMAFORO[semaforo]}`}>{ETIQUETA_SEMAFORO[semaforo]}</span>;
}

export function BarraFondo({ pctUsado, umbralPct, semaforo }: { pctUsado: number; umbralPct: number; semaforo: Semaforo }) {
  const ancho = Math.min(100, Math.max(0, pctUsado));
  return (
    <div className="cm-fondo-barra" role="img" aria-label={`Consumo ${pctUsado} % del fondo; aviso desde ${umbralPct} %`}>
      <div className={`cm-fondo-relleno${MOD[semaforo]}`} style={{ width: `${ancho}%` }} />
      <div className="cm-fondo-umbral" style={{ left: `${Math.min(100, umbralPct)}%` }} title={`Aviso desde ${umbralPct} %`} />
    </div>
  );
}

export function FondoTarjeta({ fondo, href }: { fondo: FondoVista; href?: string }) {
  const s = fondo.saldo;
  const contenido = (
    <>
      <div className="cm-fondo-cab">
        <div>
          <div className="cm-fondo-nombre">{fondo.nombre}</div>
          <div className="cm-nota">
            {fondo.ciudad} · {fondo.titular.nombre}
            {fondo.esPrincipal && " · principal"}
            {!fondo.activo && " · inactivo"}
          </div>
        </div>
        <SemaforoTag semaforo={s.semaforo} />
      </div>
      <div className="cm-nota">Disponible de {pesos(fondo.monto)}</div>
      <div className="cm-fondo-disp">{pesos(s.disponible)}</div>
      <BarraFondo pctUsado={s.pctUsado} umbralPct={fondo.umbralPct} semaforo={s.semaforo} />
      <div className="cm-nota">{s.pctUsado} % usado · aviso desde {fondo.umbralPct} %</div>
      <div className="cm-fondo-cifras">
        <div><span className="cm-nota">Gastado sin reponer</span><b>{pesos(s.gastadoNoRepuesto)}</b></div>
        <div><span className="cm-nota">Listo para reponer</span><b>{pesos(s.aprobadoSinReposicion)}</b></div>
        <div><span className="cm-nota">Reposiciones en curso</span><b>{fondo.reposicionesAbiertas}</b></div>
      </div>
    </>
  );
  const clase = `cm-fondo${MOD[s.semaforo]}`;
  return href ? <Link href={href} className={clase}>{contenido}</Link> : <div className={clase}>{contenido}</div>;
}
