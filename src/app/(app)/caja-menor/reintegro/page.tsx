// Reintegro propio: el sobrante se devuelve a la tarjeta madre y se abona a una transferencia.
import { hoyBogota, transferenciasParaLegalizar } from "@/lib/negocio/caja-menor";
import { reintegroPropioAction } from "../actions";
import { paginaCM } from "../_util";
import { fechaCorta, pesos } from "../_fmt";
import { FormAccion } from "../_components/FormAccion";
import { InputArchivo } from "../_components/InputArchivo";
import { InputMoneda } from "../_components/InputMoneda";

export default async function ReintegroPage({ searchParams }: { searchParams: Promise<{ transferencia?: string }> }) {
  const { u } = await paginaCM((x) => x.propia);
  const sp = await searchParams;
  const ts = await transferenciasParaLegalizar(u);
  const hoy = hoyBogota();

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <div className="chart-head">Registrar reintegro</div>
      {ts.length === 0 ? (
        <div className="empty">No tiene transferencias con saldo para reintegrar.</div>
      ) : (
        <FormAccion action={reintegroPropioAction} etiqueta="Registrar reintegro" className="card-body">
          <div className="field">
            <label htmlFor="transferenciaId">Transferencia a la que se abona</label>
            <select id="transferenciaId" name="transferenciaId" defaultValue={sp.transferencia ?? ""} required>
              <option value="" disabled>Seleccione…</option>
              {ts.map((t) => <option key={t.id} value={t.id}>{t.consecutivo} · {fechaCorta(t.fecha)} · saldo {pesos(t.saldos.comprometido)}</option>)}
            </select>
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="fecha">Fecha del reintegro</label>
              <input id="fecha" name="fecha" type="date" max={hoy} defaultValue={hoy} required />
            </div>
            <div className="field">
              <label htmlFor="valor">Valor ($)</label>
              <InputMoneda id="valor" name="valor" placeholder="50.000" required />
            </div>
          </div>
          <div className="field">
            <label htmlFor="referencia">Referencia del pago (opcional)</label>
            <input id="referencia" name="referencia" maxLength={80} />
          </div>
          <div className="field">
            <label>Comprobante del pago a la tarjeta madre (opcional)</label>
            <InputArchivo name="comprobante" ayuda="Captura o PDF del pago. Máximo 5 MB." />
          </div>
        </FormAccion>
      )}
    </div>
  );
}
