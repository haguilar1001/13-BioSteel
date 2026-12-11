// Configuración (Contabilidad): parámetros, rubros y titulares de caja menor.
import Link from "next/link";
import { UMBRAL_DEFECTO, listarFondos, listarRubros, listarTitulares, obtenerConfig, usuariosSinTitular } from "@/lib/negocio/caja-menor";
import {
  crearFondoAction, crearRubroAction, crearTitularAction, editarFondoAction, editarRubroAction, editarTitularAction, eliminarRubroAction, guardarConfigAction,
} from "../actions";
import { paginaCM } from "../_util";
import { FormAccion } from "../_components/FormAccion";
import { InputMoneda } from "../_components/InputMoneda";

export default async function ConfiguracionPage() {
  const { u } = await paginaCM((x) => x.configurar);
  const [config, rubros, titulares, libres, fondos] = await Promise.all([
    obtenerConfig(), listarRubros(), listarTitulares(), usuariosSinTitular(), listarFondos(u, { incluirInactivos: true }),
  ]);
  const titularesFondo = titulares.filter((t) => t.activo);

  return (
    <>
      <div className="card" style={{ marginBottom: 16, maxWidth: 760 }}>
        <div className="chart-head">Parámetros</div>
        <FormAccion action={guardarConfigAction} etiqueta="Guardar parámetros" className="card-body">
          <div className="form-grid">
            <div className="field"><label htmlFor="plazoDias">Plazo para legalizar (días)</label><input id="plazoDias" name="plazoDias" type="number" min={1} max={90} defaultValue={config.plazoDias} required /></div>
            <div className="field"><label htmlFor="topeSoporte">Tope por soporte ($)</label><InputMoneda id="topeSoporte" name="topeSoporte" defaultValue={config.topeSoporte} required /></div>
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

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Fondos fijos</div>
        <div className="card-body">
          <div className="cm-nota" style={{ marginBottom: 8 }}>
            Un fondo es un monto fijo a cargo de una responsable: gasta con su tarjeta, legaliza y pide reposición. El principal es el respaldo de la tarjeta madre
            (solo puede haber uno, a cargo del titular de la tarjeta madre). Para cambiar de responsable o desactivar un fondo no debe tener gastos sin reponer.
          </div>
          <div className="cm-lista">
            {fondos.map((f) => (
              <div key={f.id} className="cm-item">
                <FormAccion action={editarFondoAction} etiqueta="Guardar" compacto className="cm-inline cm-inline-campos">
                  <input type="hidden" name="fondoId" value={f.id} />
                  <input name="nombre" defaultValue={f.nombre} aria-label="Nombre del fondo" maxLength={80} required />
                  <input name="ciudad" defaultValue={f.ciudad} aria-label="Ciudad" maxLength={60} style={{ width: 130 }} required />
                  <select name="titularId" defaultValue={f.titular.id} aria-label="Responsable">
                    {titulares.map((t) => <option key={t.id} value={t.id} disabled={!t.activo && t.id !== f.titular.id}>{t.nombre}</option>)}
                  </select>
                  <InputMoneda name="monto" defaultValue={f.monto} aria-label="Monto ($)" style={{ width: 120 }} required />
                  <input name="umbralPct" type="number" min={1} max={100} defaultValue={f.umbralPct} aria-label="Umbral de aviso (%)" style={{ width: 70 }} title="Umbral de aviso (%)" />
                  <label className="cm-check"><input type="checkbox" name="esPrincipal" defaultChecked={f.esPrincipal} /> Principal</label>
                  <label className="cm-check"><input type="checkbox" name="activo" defaultChecked={f.activo} /> Activo</label>
                </FormAccion>
                <div className="cm-nota">
                  Gastado sin reponer ${f.saldo.gastadoNoRepuesto.toLocaleString("es-CO")} · {f.saldo.pctUsado} % usado · {f.reposicionesAbiertas} reposiciones en curso ·{" "}
                  <Link href={`/caja-menor/fondos/${f.id}`}>ver fondo</Link>
                </div>
              </div>
            ))}
          </div>
          <div className="subhead">Nuevo fondo</div>
          <FormAccion action={crearFondoAction} etiqueta="Crear fondo" limpiar compacto className="cm-inline cm-inline-campos">
            <input name="nombre" placeholder="Nombre (ej. Cali)" aria-label="Nombre del fondo" maxLength={80} required />
            <input name="ciudad" placeholder="Ciudad" aria-label="Ciudad" maxLength={60} style={{ width: 130 }} required />
            <select name="titularId" defaultValue="" aria-label="Responsable" required>
              <option value="" disabled>Responsable…</option>
              {titularesFondo.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
            <InputMoneda name="monto" placeholder="Monto ($)" aria-label="Monto ($)" style={{ width: 120 }} required />
            <input name="umbralPct" type="number" min={1} max={100} defaultValue={UMBRAL_DEFECTO} aria-label="Umbral de aviso (%)" style={{ width: 70 }} title="Umbral de aviso (%)" />
            <label className="cm-check"><input type="checkbox" name="esPrincipal" /> Principal</label>
            <label className="cm-check"><input type="checkbox" name="activo" defaultChecked /> Activo</label>
          </FormAccion>
          <div className="cm-nota" style={{ marginTop: 6 }}>Umbral: porcentaje usado desde el cual el semáforo pasa a «En aviso» y se avisa a la responsable (por omisión {UMBRAL_DEFECTO} %).</div>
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
