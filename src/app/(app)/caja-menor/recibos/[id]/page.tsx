// Detalle de un recibo de caja menor: datos, firma, foto de apoyo, estado y aprobaciones,
// descarga del PDF y anulación (con motivo) según las reglas de anularRecibo.
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatFechaHora } from "@/lib/format";
import { detalleRecibo, obtenerArchivo } from "@/lib/negocio/caja-menor";
import { Monto } from "../../../_components/Monto";
import { enteroUrl, paginaCM } from "../../_util";
import { fechaCorta, pesos } from "../../_fmt";
import { FormAccion } from "../../_components/FormAccion";
import { EstadoSoporteTag, VisorArchivo } from "../../_components/Estados";
import { anularReciboAction } from "../actions";

const AVISOS: Record<string, string> = { creado: "Recibo guardado y enviado a revisión." };

export default async function ReciboDetallePage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; tope?: string; dup?: string }> }) {
  const { u, a } = await paginaCM();
  const id = enteroUrl((await params).id);
  if (!id) notFound();
  const sp = await searchParams;

  let r;
  try { r = await detalleRecibo(u, id); } catch { notFound(); }
  const s = r.soporte;

  // La firma se incrusta como data URL: la ruta de archivos no sirve el tipo "firma".
  let firmaSrc: string | null = null;
  if (r.tieneFirma) {
    try {
      const f = await obtenerArchivo(u, "firma", r.id);
      firmaSrc = `data:${f.mime};base64,${Buffer.from(f.contenido).toString("base64")}`;
    } catch { /* se muestra sin firma */ }
  }

  const esDuenio = s.titularId === a.titular?.id;
  const puedeAnular = r.estado === "VIGENTE" && !s.relacion && s.estado !== "APROBADO" && (esDuenio || a.revisar);
  const pend = (en: Date | null, nombre?: string) => en ? `${nombre ?? ""} · ${formatFechaHora(en)}` : "Pendiente";

  return (
    <>
      {sp.ok && AVISOS[sp.ok] && <div className="alert ok" role="status">{AVISOS[sp.ok]}</div>}
      {sp.tope === "1" && <div className="alert ok" role="status">El recibo supera el tope de soporte: necesita también la aprobación de Gerencia.</div>}
      {sp.dup === "1" && <div className="alert" role="status">Hay avisos sobre este recibo; Contabilidad lo verificará.</div>}

      <div className="card">
        <div className="chart-head">
          Recibo {r.consecutivo}{" "}
          {r.estado === "ANULADO" ? <span className="tag t-bad">Anulado</span> : <EstadoSoporteTag estado={s.estado} />}
          {s.sobreTope && r.estado === "VIGENTE" && <span className="cm-nota"> · sobre el tope</span>}
        </div>
        <div className="card-body">
          <div className="cm-acciones" style={{ marginTop: 0, marginBottom: 12 }}>
            <a className="btn primary" href={`/api/caja-menor/recibo/${r.id}/pdf`}>Descargar PDF</a>
            <Link className="btn" href="/caja-menor/recibos">Todos los recibos</Link>
          </div>
          {r.estado === "VIGENTE" && s.estado !== "APROBADO" && (
            <div className="cm-nota" style={{ marginBottom: 8 }}>Mientras no esté aprobado, el PDF sale con la marca de agua «PENDIENTE DE APROBACIÓN».</div>
          )}
          {s.estado === "RECHAZADO" && r.estado === "VIGENTE" && (
            <div className="cm-error">Rechazado{s.rechazadoPor ? ` por ${s.rechazadoPor.nombre}` : ""}{s.rechazadoEn ? ` el ${formatFechaHora(s.rechazadoEn)}` : ""}: {s.motivoRechazo}</div>
          )}
          {r.estado === "ANULADO" && (
            <div className="cm-error">Anulado{r.anuladoPor ? ` por ${r.anuladoPor.nombre}` : ""}{r.anuladoEn ? ` el ${formatFechaHora(r.anuladoEn)}` : ""}: {r.motivoAnulacion}</div>
          )}

          <div className="cm-recibo-cols">
            <div>
              <table className="cm-datos">
                <tbody>
                  <tr><th>Colaborador</th><td>{s.titular.nombre}</td></tr>
                  <tr><th>Ciudad</th><td>{r.ciudad}</td></tr>
                  <tr><th>Fecha</th><td>{fechaCorta(r.fecha)}</td></tr>
                  <tr><th>Pagado a</th><td>{r.pagadoA}</td></tr>
                  <tr><th>Identificación</th><td>{r.tipoId} {r.numeroId}</td></tr>
                  <tr><th>Concepto</th><td style={{ whiteSpace: "normal" }}>{r.concepto}</td></tr>
                  <tr><th>Rubro</th><td>{s.rubro.nombre}</td></tr>
                  <tr><th>Valor</th><td><b><Monto value={r.valor} /></b></td></tr>
                  <tr><th>En letras</th><td style={{ whiteSpace: "normal" }}>{r.valorLetras}</td></tr>
                  {s.fondo
                    ? <tr><th>Fondo</th><td style={{ whiteSpace: "normal" }}>{s.fondo.nombre}</td></tr>
                    : <tr><th>Transferencias</th><td style={{ whiteSpace: "normal" }}>{s.aplicaciones.map((x) => `${x.transferencia.consecutivo} (${pesos(x.valor)})`).join(", ")}</td></tr>}
                  {s.relacion && <tr><th>Relación</th><td>{s.relacion.consecutivo}</td></tr>}
                  {s.sobreTope && s.justificacion && <tr><th>Justificación</th><td style={{ whiteSpace: "normal" }}>{s.justificacion}</td></tr>}
                </tbody>
              </table>
            </div>
            <div>
              <div className="subhead">Firma de quien recibe</div>
              {firmaSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="cm-recibo-firma-img" src={firmaSrc} alt={`Firma de ${r.pagadoA}`} />
              ) : <div className="cm-nota">Sin firma.</div>}
              {r.firmoColaborador && <div className="cm-nota">Firmó el mismo colaborador (no había a quién pedir la firma).</div>}
              {s.archivo && (
                <>
                  <div className="subhead" style={{ marginTop: 12 }}>Foto de apoyo</div>
                  <VisorArchivo tipo="soporte" id={s.id} mime={s.archivo.mime} nombre={s.archivo.nombreArchivo} />
                </>
              )}
            </div>
          </div>

          <div className="subhead" style={{ marginTop: 12 }}>Registro y aprobaciones</div>
          <table className="cm-datos">
            <tbody>
              <tr><th>Registró</th><td>{r.registradoPor?.nombre ?? "(usuario eliminado)"} · {formatFechaHora(r.createdAt)}</td></tr>
              <tr><th>Contabilidad</th><td>{pend(s.aprobContabilidadEn, s.aprobContabilidadPor?.nombre)}</td></tr>
              {s.sobreTope && <tr><th>Gerencia</th><td>{pend(s.aprobGerenciaEn, s.aprobGerenciaPor?.nombre)}</td></tr>}
            </tbody>
          </table>
        </div>

        {puedeAnular && (
          <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
            <div className="subhead">Anular este recibo</div>
            <div className="cm-nota" style={{ marginBottom: 6 }}>
              Conserva su número con estado «Anulado»{s.estado === "EN_REVISION" ? " y devuelve el saldo a la transferencia" : ""}. Para corregir un dato, anule y genere otro recibo.
            </div>
            <FormAccion action={anularReciboAction} etiqueta="Anular recibo" peligro compacto confirmar="¿Anular este recibo? No se puede deshacer.">
              <input type="hidden" name="reciboId" value={r.id} />
              <div className="field">
                <label htmlFor="motivo">Motivo (mínimo 5 caracteres)</label>
                <textarea id="motivo" name="motivo" rows={2} minLength={5} maxLength={500} required />
              </div>
            </FormAccion>
          </div>
        )}
        {!puedeAnular && r.estado === "VIGENTE" && s.estado === "APROBADO" && (
          <div className="card-body cm-nota" style={{ borderTop: "1px solid var(--line)" }}>
            Un recibo aprobado no se anula directamente: Contabilidad debe reversar el soporte antes.
          </div>
        )}
      </div>
    </>
  );
}
