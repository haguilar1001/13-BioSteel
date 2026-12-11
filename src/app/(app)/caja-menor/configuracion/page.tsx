// Configuración (Contabilidad): parámetros, rubros y titulares de caja menor.
import { listarRubros, listarTitulares, obtenerConfig, usuariosSinTitular } from "@/lib/negocio/caja-menor";
import {
  crearRubroAction, crearTitularAction, editarRubroAction, editarTitularAction, eliminarRubroAction, guardarConfigAction,
} from "../actions";
import { paginaCM } from "../_util";
import { FormAccion } from "../_components/FormAccion";

export default async function ConfiguracionPage() {
  await paginaCM((x) => x.configurar);
  const [config, rubros, titulares, libres] = await Promise.all([obtenerConfig(), listarRubros(), listarTitulares(), usuariosSinTitular()]);

  return (
    <>
      <div className="card" style={{ marginBottom: 16, maxWidth: 760 }}>
        <div className="chart-head">Parámetros</div>
        <FormAccion action={guardarConfigAction} etiqueta="Guardar parámetros" className="card-body">
          <div className="form-grid">
            <div className="field"><label htmlFor="plazoDias">Plazo para legalizar (días)</label><input id="plazoDias" name="plazoDias" type="number" min={1} max={90} defaultValue={config.plazoDias} required /></div>
            <div className="field"><label htmlFor="topeSoporte">Tope por soporte ($)</label><input id="topeSoporte" name="topeSoporte" inputMode="numeric" defaultValue={config.topeSoporte} required /></div>
            <div className="field"><label htmlFor="formatoCodigo">Código del formato</label><input id="formatoCodigo" name="formatoCodigo" defaultValue={config.formatoCodigo} maxLength={30} /></div>
            <div className="field"><label htmlFor="formatoVersion">Versión del formato</label><input id="formatoVersion" name="formatoVersion" defaultValue={config.formatoVersion} maxLength={10} /></div>
            <div className="field"><label htmlFor="formatoFecha">Fecha del formato</label><input id="formatoFecha" name="formatoFecha" type="date" defaultValue={config.formatoFecha ?? ""} /></div>
          </div>
          <div className="cm-nota">El plazo cuenta días calendario desde la fecha de la transferencia. Un soporte sobre el tope exige justificación y aprobación de Gerencia.</div>
        </FormAccion>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Rubros</div>
        <div className="card-body">
          <div className="cm-lista">
            {rubros.map((r) => (
              <div key={r.id} className="cm-item">
                <div className="cm-acciones" style={{ alignItems: "flex-end" }}>
                  <FormAccion action={editarRubroAction} etiqueta="Guardar" compacto className="cm-inline cm-inline-campos">
                    <input type="hidden" name="rubroId" value={r.id} />
                    <input name="nombre" defaultValue={r.nombre} aria-label="Nombre del rubro" maxLength={80} required />
                    <input name="cuentaSiesa" defaultValue={r.cuentaSiesa} placeholder="Cuenta Siesa" aria-label="Cuenta Siesa" maxLength={20} style={{ width: 120 }} />
                    <input name="orden" type="number" min={0} max={9999} defaultValue={r.orden} aria-label="Orden" style={{ width: 80 }} />
                    <label className="cm-check"><input type="checkbox" name="activo" defaultChecked={r.activo} /> Activo</label>
                  </FormAccion>
                  {r._count.soportes === 0 ? (
                    <FormAccion action={eliminarRubroAction} etiqueta="Eliminar" peligro compacto confirmar={`¿Eliminar el rubro "${r.nombre}"?`} className="cm-inline">
                      <input type="hidden" name="rubroId" value={r.id} />
                    </FormAccion>
                  ) : <span className="cm-nota">{r._count.soportes} soportes</span>}
                </div>
              </div>
            ))}
          </div>
          <div className="subhead">Nuevo rubro</div>
          <FormAccion action={crearRubroAction} etiqueta="Crear rubro" limpiar compacto className="cm-inline cm-inline-campos">
            <input name="nombre" placeholder="Nombre" aria-label="Nombre" maxLength={80} required />
            <input name="cuentaSiesa" placeholder="Cuenta Siesa" aria-label="Cuenta Siesa" maxLength={20} style={{ width: 120 }} />
            <input name="orden" type="number" min={0} max={9999} defaultValue={0} aria-label="Orden" style={{ width: 80 }} />
            <label className="cm-check"><input type="checkbox" name="activo" defaultChecked /> Activo</label>
          </FormAccion>
        </div>
      </div>

      <div className="card">
        <div className="chart-head">Titulares de tarjeta</div>
        <div className="card-body">
          <div className="cm-lista">
            {titulares.map((t) => (
              <div key={t.id} className="cm-item">
                <FormAccion action={editarTitularAction} etiqueta="Guardar" compacto className="cm-inline cm-inline-campos">
                  <input type="hidden" name="titularId" value={t.id} />
                  <input name="nombre" defaultValue={t.nombre} aria-label="Nombre" maxLength={120} required />
                  <input name="documento" defaultValue={t.documento ?? ""} placeholder="Documento" aria-label="Documento" maxLength={20} style={{ width: 130 }} />
                  <input name="nombreExtracto" defaultValue={t.nombreExtracto ?? ""} placeholder="Nombre en el extracto" aria-label="Nombre en el extracto" maxLength={120} />
                  <select name="usuarioId" defaultValue={t.usuario?.id ?? ""} aria-label="Usuario vinculado">
                    <option value="">Sin usuario</option>
                    {t.usuario && <option value={t.usuario.id}>{t.usuario.nombre} ({t.usuario.email})</option>}
                    {libres.map((l) => <option key={l.id} value={l.id}>{l.nombre} ({l.email}) · {l.rol.nombre}</option>)}
                  </select>
                  <label className="cm-check"><input type="checkbox" name="esTarjetaMadre" defaultChecked={t.esTarjetaMadre} /> Tarjeta madre</label>
                  <label className="cm-check"><input type="checkbox" name="activo" defaultChecked={t.activo} /> Activo</label>
                </FormAccion>
                <div className="cm-nota">{t._count.transferencias} transferencias</div>
              </div>
            ))}
          </div>
          <div className="subhead">Nuevo titular</div>
          <FormAccion action={crearTitularAction} etiqueta="Crear titular" limpiar compacto className="cm-inline cm-inline-campos">
            <input name="nombre" placeholder="Nombre" aria-label="Nombre" maxLength={120} required />
            <input name="documento" placeholder="Documento" aria-label="Documento" maxLength={20} style={{ width: 130 }} />
            <input name="nombreExtracto" placeholder="Nombre en el extracto" aria-label="Nombre en el extracto" maxLength={120} />
            <select name="usuarioId" defaultValue="" aria-label="Usuario vinculado">
              <option value="">Sin usuario</option>
              {libres.map((l) => <option key={l.id} value={l.id}>{l.nombre} ({l.email}) · {l.rol.nombre}</option>)}
            </select>
            <label className="cm-check"><input type="checkbox" name="esTarjetaMadre" /> Tarjeta madre</label>
            <label className="cm-check"><input type="checkbox" name="activo" defaultChecked /> Activo</label>
          </FormAccion>
          <div className="cm-nota" style={{ marginTop: 8 }}>Para que un colaborador vea &ldquo;Mi caja menor&rdquo; debe estar vinculado a su titular. Su rol puede ser cualquiera; &ldquo;Colaborador – Caja menor&rdquo; solo da acceso a este módulo.</div>
        </div>
      </div>
    </>
  );
}
