"use client";
// Formulario del recibo de caja menor digital. El reparto entre transferencias viaja
// como JSON en un campo oculto (igual que legalizar); la capa de negocio vuelve a
// validar todo (suma = valor, saldos, propiedad, tope, firma, foto).
import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { valorEnLetras, VALOR_MAXIMO_LETRAS } from "@/lib/negocio/caja-menor/valor-en-letras";
import { fechaCorta, pesos } from "../_fmt";
import type { EstadoAccion } from "../tipos";
import { ANTICIPOS, DestinoFondo, cupoFondo, type FondoOpcion } from "../_components/DestinoFondo";
import { FirmaCanvas } from "../_components/FirmaCanvas";
import { InputArchivo } from "../_components/InputArchivo";
import { InputMoneda } from "../_components/InputMoneda";
import type { PrellenadoRecibo } from "../_components/prellenado-recibo";
import { crearReciboAction } from "./actions";

interface TransferenciaOpcion { id: number; consecutivo: string; fecha: string; saldo: number; etiquetaEstado: string }

interface Props {
  transferencias: TransferenciaOpcion[]; // saldo = lo que aún se puede legalizar
  rubros: { id: number; nombre: string }[];
  ciudades: string[];
  tiposId: string[];
  tope: number;
  hoy: string;
  /** Prellenado ya depurado por la página (viene de Legalizar). */
  inicial?: PrellenadoRecibo;
  /** Fondos fijos activos de la responsable. */
  fondos?: FondoOpcion[];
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

export function FormRecibo({ transferencias, rubros, ciudades, tiposId, tope, hoy, inicial, fondos = [] }: Props) {
  const [estado, formAction, pendiente] = useActionState(crearReciboAction, {} as EstadoAccion);
  const saldos = new Map(transferencias.map((t) => [t.id, t.saldo]));
  const orden = transferencias.map((t) => t.id);

  const [ciudad, setCiudad] = useState(ciudades[0] ?? "__otra");
  const aplicadas = inicial?.aplicaciones ?? [];
  const conValor = aplicadas.some((a) => a.valor > 0);
  const [valorTxt, setValorTxt] = useState(() => {
    if (inicial?.valor) return String(inicial.valor);
    // Sin total escrito pero con valores aplicados: el total es su suma.
    return conValor ? String(aplicadas.reduce((s, a) => s + a.valor, 0)) : "";
  });
  const [manual, setManual] = useState(conValor); // valores traídos de Legalizar se respetan tal cual
  const [sel, setSel] = useState<Record<number, string>>(() => {
    if (aplicadas.length > 0) return Object.fromEntries(aplicadas.map((a) => [a.transferenciaId, a.valor > 0 ? String(a.valor) : ""]));
    const primera = orden[0];
    return primera ? { [primera]: "" } : {};
  });
  const [destino, setDestino] = useState<string>(() => {
    if (inicial?.fondoId && fondos.some((f) => f.id === inicial.fondoId)) return String(inicial.fondoId);
    return transferencias.length > 0 || fondos.length === 0 ? ANTICIPOS : String(fondos[0]!.id);
  });
  const [firmaVacia, setFirmaVacia] = useState(true);

  const valor = aEntero(valorTxt);
  const ids = orden.filter((id) => id in sel);
  const efectivos: Record<number, string> = manual ? sel : { ...sel, ...repartir(valor, ids, saldos) };
  const suma = ids.reduce((s, id) => s + aEntero(efectivos[id] ?? ""), 0);
  const excede = ids.find((id) => aEntero(efectivos[id] ?? "") > (saldos.get(id) ?? 0));
  const fondo = fondos.find((f) => String(f.id) === destino);
  const cuadra = fondo
    ? valor > 0 && !cupoFondo(fondo, valor).excede
    : valor > 0 && ids.length > 0 && suma === valor && excede === undefined;
  const sobreTope = valor > tope;
  const letras = valor > 0 && valor <= VALOR_MAXIMO_LETRAS ? valorEnLetras(valor) : "";

  function alternar(id: number) {
    const nuevo = { ...efectivos };
    if (id in nuevo) delete nuevo[id]; else nuevo[id] = "";
    setSel(nuevo);
  }
  function cambiarMonto(id: number, txt: string) {
    setSel({ ...efectivos, [id]: txt });
    setManual(true);
  }
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }

  const aplicaciones = fondo ? [] : ids.map((id) => ({ transferenciaId: id, valor: aEntero(efectivos[id] ?? "") }));

  if (transferencias.length === 0 && fondos.length === 0) {
    return (
      <div className="card-body">
        <div className="alert">No tiene transferencias con saldo por legalizar: sin una transferencia no se puede generar un recibo.</div>
        <Link href="/caja-menor" className="btn">Volver</Link>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="card-body">
      {estado.error && <div className="alert" role="alert">{estado.error}</div>}
      <input type="hidden" name="aplicaciones" value={JSON.stringify(aplicaciones)} />
      <div className="cm-nota" style={{ marginBottom: 8 }}>El consecutivo (RCM-…) se asigna al guardar. El recibo queda en revisión de Contabilidad.</div>

      <div className="subhead">1. Datos del recibo</div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="ciudad">Ciudad</label>
          <select id="ciudad" name="ciudad" value={ciudad} onChange={(e) => setCiudad(e.target.value)} required>
            {ciudades.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value="__otra">Otra…</option>
          </select>
          {ciudad === "__otra" && <input name="ciudadOtra" placeholder="Escriba la ciudad" maxLength={60} required aria-label="Otra ciudad" />}
        </div>
        <div className="field">
          <label htmlFor="fecha">Fecha</label>
          <input id="fecha" name="fecha" type="date" max={hoy} defaultValue={inicial?.fecha ?? hoy} required />
        </div>
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label htmlFor="pagadoA">Pagado a (quien recibe el dinero)</label>
          <input id="pagadoA" name="pagadoA" defaultValue={inicial?.pagadoA ?? ""} maxLength={150} autoComplete="off" required />
        </div>
        <div className="field">
          <label htmlFor="tipoId">Tipo de identificación</label>
          <select id="tipoId" name="tipoId" defaultValue={tiposId[0]} required>
            {tiposId.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="numeroId">Número</label>
          <input id="numeroId" name="numeroId" defaultValue={inicial?.numeroId ?? ""} inputMode="numeric" maxLength={30} autoComplete="off" required />
        </div>
        <div className="field">
          <label htmlFor="rubroId">Rubro</label>
          <select id="rubroId" name="rubroId" defaultValue={inicial?.rubroId ?? ""} required>
            <option value="" disabled>Seleccione…</option>
            {rubros.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="valor">Valor ($)</label>
          <InputMoneda id="valor" name="valor" value={valor || null} onChange={(n) => setValorTxt(n == null ? "" : String(n))} placeholder="20.000" required />
          {valor > 0 && <span className="cm-nota">{pesos(valor)}</span>}
        </div>
      </div>
      <div className="field">
        <label>Valor en letras</label>
        <div className="cm-recibo-letras" aria-live="polite">{letras || "Se llena solo al escribir el valor."}</div>
      </div>
      <div className="field">
        <label htmlFor="concepto">Concepto (qué se pagó y para qué)</label>
        <textarea id="concepto" name="concepto" rows={2} defaultValue={inicial?.concepto ?? ""} maxLength={500} required />
      </div>
      {sobreTope && (
        <div className="field">
          <label htmlFor="justificacion">Justificación (el valor supera el tope de {pesos(tope)})</label>
          <textarea id="justificacion" name="justificacion" rows={3} minLength={10} maxLength={1000} required />
          <span className="cm-nota">Este recibo necesitará también la aprobación de Gerencia.</span>
        </div>
      )}

      {fondos.length > 0 && (
        <DestinoFondo fondos={fondos} destino={destino} onCambio={setDestino} hayAnticipos={transferencias.length > 0} valor={valor} />
      )}

      {!fondo && <div className="subhead">2. ¿A qué transferencia(s) se aplica?</div>}
      {!fondo && <div className="cm-lista">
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
                  <InputMoneda
                    id={`ap-${t.id}`} value={aEntero(efectivos[t.id] ?? "") || null} onChange={(n) => cambiarMonto(t.id, n == null ? "" : String(n))}
                    readOnly={!manual && ids.length === 1} placeholder="0"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>}
      {!fondo && ids.length > 1 && !manual && <div className="cm-nota">Reparto automático (la más antigua primero). Puede editar cada valor.</div>}
      {!fondo && valor > 0 && ids.length > 0 && !cuadra && excede === undefined && (
        <div className="cm-error" role="alert">
          {suma < valor ? `Falta aplicar ${pesos(valor - suma)}` : `Se aplicó ${pesos(suma - valor)} de más`}: la suma debe ser igual al valor del recibo ({pesos(valor)}).
        </div>
      )}
      {!fondo && excede !== undefined && (
        <div className="cm-error" role="alert">
          El valor aplicado a {transferencias.find((t) => t.id === excede)?.consecutivo} supera su saldo por legalizar ({pesos(saldos.get(excede) ?? 0)}). Reparta el resto en otra transferencia.
        </div>
      )}
      {!fondo && ids.length === 0 && <div className="cm-error" role="alert">Elija al menos una transferencia.</div>}

      <div className="subhead">3. Firma de quien recibe</div>
      <FirmaCanvas onCambio={(e) => setFirmaVacia(e.vacia)} />

      <div className="subhead">4. Foto de apoyo (opcional)</div>
      <div className="field">
        <label>Placa del taxi, producto comprado…</label>
        <InputArchivo name="foto" ayuda="Solo imagen (JPG, PNG o WEBP). Con «Tomar foto» abre la cámara; se comprime sola." />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        <button type="submit" className="btn primary" disabled={pendiente || !cuadra || firmaVacia}>
          {pendiente ? "Guardando…" : "Guardar y enviar a revisión"}
        </button>
        <Link href="/caja-menor" className="btn">Cancelar</Link>
      </div>
      {firmaVacia && <div className="cm-nota" style={{ marginTop: 6 }}>Falta la firma para poder guardar.</div>}
    </form>
  );
}
