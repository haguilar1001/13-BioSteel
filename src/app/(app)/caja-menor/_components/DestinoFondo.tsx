"use client";
// Destino del gasto: «Anticipo(s)» o uno de los fondos fijos de la responsable.
// Lo comparten Legalizar y el recibo digital. El valor viaja en el campo oculto `fondoId`
// (vacío = anticipos); el servidor vuelve a validar el fondo y el cupo.
import { pesos } from "../_fmt";

export interface FondoOpcion {
  id: number;
  nombre: string;
  esPrincipal: boolean;
  monto: number;
  /** Disponible ya sin contar el gasto que se edita. */
  disponible: number;
}

export const ANTICIPOS = "anticipos";

/** Resultado de comparar un valor contra el disponible de un fondo. */
export function cupoFondo(f: FondoOpcion, valor: number): { excede: boolean; avisa: boolean; queda: number } {
  const queda = f.disponible - valor;
  return { excede: queda < 0 && !f.esPrincipal, avisa: queda < 0 && f.esPrincipal, queda };
}

interface Props {
  fondos: FondoOpcion[];
  destino: string;
  onCambio: (d: string) => void;
  /** Hay transferencias con saldo (si no, «Anticipo(s)» no se ofrece). */
  hayAnticipos: boolean;
  /** Al editar no se cambia de destino. */
  bloqueado?: boolean;
  valor: number;
}

export function DestinoFondo({ fondos, destino, onCambio, hayAnticipos, bloqueado, valor }: Props) {
  const fondo = fondos.find((f) => String(f.id) === destino);
  const cupo = fondo ? cupoFondo(fondo, valor) : null;
  return (
    <div className="cm-fondo-sel">
      <div className="field">
        <label htmlFor="destino">Imputar el gasto a</label>
        <select id="destino" value={destino} onChange={(e) => onCambio(e.target.value)} disabled={bloqueado}>
          {(hayAnticipos || destino === ANTICIPOS) && <option value={ANTICIPOS}>Anticipo(s) — transferencias Bink</option>}
          {fondos.map((f) => <option key={f.id} value={f.id}>Fondo {f.nombre}</option>)}
        </select>
      </div>
      <input type="hidden" name="fondoId" value={fondo ? fondo.id : ""} />
      {fondo && (
        <div className={`cm-fondo-disponible${cupo?.excede ? " cm-fondo-agotado" : cupo?.avisa || fondo.disponible <= 0 ? " cm-fondo-aviso" : ""}`} role="status">
          Disponible del fondo <b>{fondo.nombre}</b>: <b>{pesos(fondo.disponible)}</b> de {pesos(fondo.monto)}.
          {valor > 0 && cupo && !cupo.excede && <> Después de este gasto: <b>{pesos(cupo.queda)}</b>.</>}
        </div>
      )}
      {fondo && cupo?.excede && (
        <div className="cm-error" role="alert">
          El gasto ({pesos(valor)}) supera el disponible del fondo ({pesos(Math.max(fondo.disponible, 0))}). Solicite la reposición antes de registrar más gastos.
        </div>
      )}
      {fondo && cupo?.avisa && (
        <div className="cm-nota" role="status">El fondo principal no bloquea el gasto, pero quedaría en negativo: Contabilidad deberá pedir la reposición a la empresa.</div>
      )}
    </div>
  );
}
