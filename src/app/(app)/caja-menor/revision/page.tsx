// Bandeja de revisión. Contabilidad (cajamenor.revisar): todos los soportes en revisión.
// Gerencia (cajamenor.aprobar_tope): los sobre el tope pendientes de su aprobación.
// La bandeja y las acciones validan el permiso y que nadie revise lo propio (capa de negocio).
import { formatFecha, formatFechaHora } from "@/lib/format";
import { ETIQUETA_TIPO_SOPORTE, bandejaRevision, versionSoporte, type RolRevision, type SoporteVista, type TipoSoporte } from "@/lib/negocio/caja-menor";
import { Monto } from "../../_components/Monto";
import { aprobarAction, rechazarAction } from "../actions";
import { paginaCM } from "../_util";
import { pesos } from "../_fmt";
import { FormAccion } from "../_components/FormAccion";
import { VisorArchivo } from "../_components/Estados";

function Tarjeta({ s, como }: { s: SoporteVista; como: RolRevision }) {
  return (
    <div className="card cm-revision" style={{ marginBottom: 12 }}>
      <div className="cm-revision-visor">
        {s.archivo
          ? <VisorArchivo tipo="soporte" id={s.id} mime={s.archivo.mime} nombre={s.archivo.nombreArchivo} />
          : <div className="empty">Sin archivo adjunto (recibo de caja menor).</div>}
      </div>
      <div className="card-body">
        <div className="cm-fila">
          <b>{s.titular.nombre}</b>
          <span className="num"><b><Monto value={s.valor} /></b></span>
        </div>
        <div className="cm-nota">Registrado {formatFechaHora(s.createdAt)}{s.registradoPor ? ` por ${s.registradoPor.nombre}` : ""}</div>
        <table className="cm-datos">
          <tbody>
            <tr><th>Tipo</th><td>{ETIQUETA_TIPO_SOPORTE[s.tipo as TipoSoporte] ?? s.tipo}</td></tr>
            <tr><th>Rubro</th><td>{s.rubro.nombre}{s.rubro.cuentaSiesa ? ` (${s.rubro.cuentaSiesa})` : ""}</td></tr>
            <tr><th>Fecha del gasto</th><td>{formatFecha(s.fechaGasto)}</td></tr>
            <tr><th>Tercero</th><td>{s.tercero} · {s.terceroDoc}</td></tr>
            {s.numero && <tr><th>Número</th><td>{s.numero}</td></tr>}
            {s.cufe && <tr><th>CUFE</th><td style={{ wordBreak: "break-all", whiteSpace: "normal" }}>{s.cufe}</td></tr>}
            <tr><th>Detalle</th><td style={{ whiteSpace: "normal" }}>{s.detalle}</td></tr>
            <tr><th>{s.fondo ? "Fondo" : "Aplicado a"}</th><td style={{ whiteSpace: "normal" }}>{s.fondo ? s.fondo.nombre : s.aplicaciones.map((x) => `${x.transferencia.consecutivo} (${formatFecha(x.transferencia.fecha)}): ${pesos(x.valor)}`).join(" · ")}</td></tr>
          </tbody>
        </table>
        {s.sobreTope && (
          <div className="alert" style={{ background: "var(--w1-t)", color: "var(--ink)", borderColor: "var(--w1)", marginTop: 8 }}>
            <b>Sobre el tope</b> — requiere Contabilidad y Gerencia (personas distintas).<br />
            Contabilidad: {s.aprobContabilidadPor ? `aprobó ${s.aprobContabilidadPor.nombre}` : "pendiente"} · Gerencia: {s.aprobGerenciaPor ? `aprobó ${s.aprobGerenciaPor.nombre}` : "pendiente"}
            {s.justificacion && <><br /><i>Justificación: {s.justificacion}</i></>}
          </div>
        )}
        <div className="cm-acciones">
          <FormAccion action={aprobarAction} etiqueta="Aprobar" compacto className="cm-inline">
            <input type="hidden" name="soporteId" value={s.id} />
            <input type="hidden" name="como" value={como} />
            <input type="hidden" name="version" value={versionSoporte(s.updatedAt)} />
          </FormAccion>
          <FormAccion action={rechazarAction} etiqueta="Rechazar" peligro compacto className="cm-inline">
            <input type="hidden" name="soporteId" value={s.id} />
            <input type="hidden" name="como" value={como} />
            <input type="hidden" name="version" value={versionSoporte(s.updatedAt)} />
            <input name="motivo" placeholder="Motivo del rechazo (obligatorio)" minLength={5} maxLength={500} required />
          </FormAccion>
        </div>
      </div>
    </div>
  );
}

export default async function RevisionPage() {
  const { u, a } = await paginaCM((x) => x.revisar || x.aprobarTope);
  const [contab, gerencia] = await Promise.all([
    a.revisar ? bandejaRevision(u, "CONTABILIDAD") : Promise.resolve(null),
    a.aprobarTope ? bandejaRevision(u, "GERENCIA") : Promise.resolve(null),
  ]);

  return (
    <>
      {contab && (
        <section style={{ marginBottom: 24 }}>
          <h2 style={{ marginBottom: 8 }}>Contabilidad · {contab.length} por revisar</h2>
          {contab.length === 0 ? <div className="card"><div className="empty">No hay soportes pendientes de revisión.</div></div>
            : contab.map((s) => <Tarjeta key={`c${s.id}`} s={s} como="CONTABILIDAD" />)}
        </section>
      )}
      {gerencia && (
        <section>
          <h2 style={{ marginBottom: 8 }}>Gerencia · {gerencia.length} sobre el tope por aprobar</h2>
          {gerencia.length === 0 ? <div className="card"><div className="empty">No hay soportes sobre el tope pendientes de su aprobación.</div></div>
            : gerencia.map((s) => <Tarjeta key={`g${s.id}`} s={s} como="GERENCIA" />)}
        </section>
      )}
    </>
  );
}
