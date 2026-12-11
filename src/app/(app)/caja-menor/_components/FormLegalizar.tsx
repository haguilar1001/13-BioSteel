"use client";
// Formulario de legalización (crear o editar un soporte EN_REVISION propio).
// El reparto entre transferencias viaja como JSON en un campo oculto; la capa de
// negocio vuelve a validar todo (suma = valor, saldos, propiedad, tope, archivo).
import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { avisoDuplicadoAction, guardarSoporteAction } from "../actions";
import { fechaCorta, pesos } from "../_fmt";
import type { EstadoAccion } from "../tipos";
import { InputArchivo } from "./InputArchivo";

export interface TransferenciaOpcion { id: number; consecutivo: string; fecha: string; saldo: number; etiquetaEstado: string }
export interface SoporteInicial {
  soporteId: number;
  tipo: string;
  rubroId: number;
  fechaGasto: string;
  valor: number;
  tercero: string;
  terceroDoc: string;
  detalle: string;
  numero: string;
  cufe: string;
  justificacion: string;
  aplicaciones: { transferenciaId: number; valor: number }[];
  nombreArchivo: string | null;
}

interface Props {
  transferencias: TransferenciaOpcion[]; // saldo = lo que aún se puede legalizar (ya sin este soporte, si se edita)
  rubros: { id: number; nombre: string }[];
  tipos: { valor: string; etiqueta: string }[];
  tope: number;
  hoy: string;
  inicial?: SoporteInicial;
  preseleccion?: number;
}

const aEntero = (t: string): number => Number(t.replace(/\D/g, "")) || 0;

/** Reparte `valor` entre las transferencias elegidas (la más antigua primero), sin pasar del saldo de cada una. */
function repartir(valor: number, ids: number[], saldos: Map<number, number>): Record<number, string> {
  const out: Record<number, string> = {};
  let resto = valor;
  ids.forEach((id, i) => {
    const esUltima = i === ids.length - 1;
    const parte = esUltima ? resto : Math.min(resto, saldos.get(id) ?? 0);
    out[id] = parte > 0 ? String(parte) : "";
    resto -= Math.max(parte, 0);
  });
  return out;
}

export function FormLegalizar({ transferencias, rubros, tipos, tope, hoy, inicial, preseleccion }: Props) {
  const [estado, formAction, pendiente] = useActionState(guardarSoporteAction, {} as EstadoAccion);
  const saldos = new Map(transferencias.map((t) => [t.id, t.saldo]));
  const orden = transferencias.map((t) => t.id);

  const [tipo, setTipo] = useState(inicial?.tipo ?? "FACTURA_ELECTRONICA");
  const [valorTxt, setValorTxt] = useState(inicial ? String(inicial.valor) : "");
  const [manual, setManual] = useState(!!inicial);
  const [sel, setSel] = useState<Record<number, string>>(() => {
    if (inicial) return Object.fromEntries(inicial.aplicaciones.map((a) => [a.transferenciaId, String(a.valor)]));
    const primera = preseleccion && saldos.has(preseleccion) ? preseleccion : orden[0];
    return primera ? { [primera]: "" } : {};
  });
  const [doc, setDoc] = useState(inicial?.terceroDoc ?? "");
  const [numero, setNumero] = useState(inicial?.numero ?? "");
  const [duplicado, setDuplicado] = useState<string | null>(null);

  const valor = aEntero(valorTxt);
  const ids = orden.filter((id) => id in sel);
  const efectivos: Record<number, string> = manual ? sel : { ...sel, ...repartir(valor, ids, saldos) };
  const suma = ids.reduce((s, id) => s + aEntero(efectivos[id] ?? ""), 0);
  const excede = ids.find((id) => aEntero(efectivos[id] ?? "") > (saldos.get(id) ?? 0));
  const cuadra = valor > 0 && ids.length > 0 && suma === valor && excede === undefined;
  const sobreTope = valor > tope;
  const archivoRequerido = tipo !== "RECIBO_CAJA_MENOR" && !inicial?.nombreArchivo;

  function alternar(id: number) {
    const nuevo = { ...efectivos };
    if (id in nuevo) delete nuevo[id]; else nuevo[id] = "";
    setSel(nuevo); // en modo manual el usuario ajusta el monto de la fila agregada
  }

  function cambiarMonto(id: number, txt: string) {
    setSel({ ...efectivos, [id]: txt });
    setManual(true);
  }

  async function revisarDuplicado(d: string, n: string) {
    if (!d.trim() || !n.trim()) { setDuplicado(null); return; }
    try { setDuplicado(await avisoDuplicadoAction(d, n, inicial?.soporteId)); } catch { setDuplicado(null); }
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }

  const aplicaciones = ids.map((id) => ({ transferenciaId: id, valor: aEntero(efectivos[id] ?? "") }));

  return (
    <form onSubmit={enviar} className="card-body">
      {estado.error && <div className="alert" role="alert">{estado.error}</div>}
      {inicial && <input type="hidden" name="soporteId" value={inicial.soporteId} />}
      <input type="hidden" name="aplicaciones" value={JSON.stringify(aplicaciones)} />

      <div className="subhead">1. ¿Qué transferencia(s) legaliza?</div>
      {transferencias.length === 0 ? (
        <div className="alert">No tiene transferencias con saldo por legalizar.</div>
      ) : (
        <div className="cm-lista">
          {transferencias.map((t) => {
            const marcada = t.id in sel;
            return (
              <div key={t.id} className={`cm-item${marcada ? " cm-sel" : ""}`}>
                <label className="cm-check">
                  <input type="checkbox" checked={marcada} onChange={() => alternar(t.id)} />
                  <span>
                    <b>{t.consecutivo}</b> · {fechaCorta(t.fecha)} · {t.etiquetaEstado}
                    <br /><span className="cm-nota">Por legalizar: {pesos(t.saldo)}</span>
                  </span>
                </label>
                {marcada && (
                  <div className="field" style={{ margin: "8px 0 0" }}>
                    <label htmlFor={`ap-${t.id}`}>Valor aplicado a {t.consecutivo}</label>
                    <input
                      id={`ap-${t.id}`} inputMode="numeric" value={efectivos[t.id] ?? ""} onChange={(e) => cambiarMonto(t.id, e.target.value)}
                      readOnly={!manual && ids.length === 1} placeholder="0"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {ids.length > 1 && !manual && <div className="cm-nota">Reparto automático (la más antigua primero). Puede editar cada valor.</div>}
      {valor > 0 && ids.length > 0 && !cuadra && (
        <div className="cm-error" role="alert">
          {suma < valor ? `Falta aplicar ${pesos(valor - suma)}` : `Se aplicó ${pesos(suma - valor)} de más`}: la suma debe ser igual al valor del soporte ({pesos(valor)}).
        </div>
      )}

      {excede !== undefined && (
        <div className="cm-error" role="alert">
          El valor aplicado a {transferencias.find((t) => t.id === excede)?.consecutivo} supera su saldo por legalizar ({pesos(saldos.get(excede) ?? 0)}). Reparta el resto en otra transferencia.
        </div>
      )}

      <div className="subhead">2. Datos del soporte</div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="tipo">Tipo de soporte</label>
          <select id="tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} required>
            {tipos.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rubroId">Rubro</label>
          <select id="rubroId" name="rubroId" defaultValue={inicial?.rubroId ?? ""} required>
            <option value="" disabled>Seleccione…</option>
            {rubros.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="fechaGasto">Fecha del gasto</label>
          <input id="fechaGasto" name="fechaGasto" type="date" max={hoy} defaultValue={inicial?.fechaGasto ?? hoy} required />
        </div>
        <div className="field">
          <label htmlFor="valor">Valor ($)</label>
          <input id="valor" name="valor" inputMode="numeric" value={valorTxt} onChange={(e) => setValorTxt(e.target.value)} placeholder="45000" required />
          {valor > 0 && <span className="cm-nota">{pesos(valor)}</span>}
        </div>
        <div className="field">
          <label htmlFor="tercero">Tercero (proveedor)</label>
          <input id="tercero" name="tercero" defaultValue={inicial?.tercero ?? ""} maxLength={150} required />
        </div>
        <div className="field">
          <label htmlFor="terceroDoc">NIT o cédula</label>
          <input
            id="terceroDoc" name="terceroDoc" value={doc} maxLength={30} required
            onChange={(e) => setDoc(e.target.value)} onBlur={() => void revisarDuplicado(doc, numero)}
          />
        </div>
        <div className="field">
          <label htmlFor="numero">Número de factura / documento (opcional)</label>
          <input
            id="numero" name="numero" value={numero} maxLength={40}
            onChange={(e) => setNumero(e.target.value)} onBlur={() => void revisarDuplicado(doc, numero)}
          />
        </div>
        <div className="field">
          <label htmlFor="cufe">CUFE (opcional)</label>
          <input id="cufe" name="cufe" defaultValue={inicial?.cufe ?? ""} maxLength={120} />
        </div>
      </div>
      {duplicado && <div className="alert" style={{ background: "var(--w1-t)", color: "var(--ink)", borderColor: "var(--w1)" }} role="status">{duplicado}</div>}
      <div className="field">
        <label htmlFor="detalle">Detalle del gasto</label>
        <textarea id="detalle" name="detalle" rows={2} defaultValue={inicial?.detalle ?? ""} maxLength={500} required />
      </div>

      {sobreTope && (
        <div className="field">
          <label htmlFor="justificacion">Justificación (el valor supera el tope de {pesos(tope)})</label>
          <textarea id="justificacion" name="justificacion" rows={3} defaultValue={inicial?.justificacion ?? ""} minLength={10} maxLength={1000} required />
          <span className="cm-nota">Este soporte necesitará también la aprobación de Gerencia.</span>
        </div>
      )}

      <div className="subhead">3. Archivo</div>
      <div className="field">
        <label>{archivoRequerido ? "Foto o PDF del soporte (obligatorio)" : "Foto o PDF del soporte"}</label>
        <InputArchivo name="archivo" requerido={archivoRequerido} ayuda="JPG, PNG, WEBP o PDF. Máximo 5 MB; las fotos se comprimen solas." />
        {inicial?.nombreArchivo && <span className="cm-nota">Archivo actual: {inicial.nombreArchivo}. Suba otro solo si desea reemplazarlo.</span>}
        {tipo === "RECIBO_CAJA_MENOR" && <span className="cm-nota">El recibo de caja menor no exige archivo.</span>}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        <button type="submit" className="btn primary" disabled={pendiente || !cuadra}>
          {pendiente ? "Guardando…" : inicial ? "Guardar cambios" : "Enviar a revisión"}
        </button>
        <Link href="/caja-menor" className="btn">Cancelar</Link>
      </div>
      {inicial && <div className="cm-nota" style={{ marginTop: 8 }}>Al guardar, el soporte vuelve a revisión completa (se pierden las aprobaciones parciales).</div>}
    </form>
  );
}
