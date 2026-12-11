// ==========================================================
// Mi caja menor (móvil primero): saldo pendiente, transferencias con su estado,
// soportes con estado y motivo de rechazo, y accesos a Legalizar / Reintegro.
// El titular sale SIEMPRE de la sesión (miCajaMenor).
// ==========================================================
import Link from "next/link";
import { formatFecha, formatFechaHora } from "@/lib/format";
import { ETIQUETA_TIPO_SOPORTE, miCajaMenor, misReintegros, misSoportes, type TipoSoporte } from "@/lib/negocio/caja-menor";
import { Monto } from "../_components/Monto";
import { paginaCM } from "./_util";
import { fechaCorta, pesos } from "./_fmt";
import { EstadoSoporteTag, EstadoTransferenciaTag } from "./_components/Estados";

const AVISOS: Record<string, string> = {
  soporte: "Soporte enviado a revisión.",
  "soporte-editado": "Soporte actualizado; vuelve a revisión.",
  "soporte-eliminado": "Soporte eliminado.",
  reintegro: "Reintegro registrado.",
};

export default async function MiCajaMenorPage({ searchParams }: { searchParams: Promise<{ ok?: string; dup?: string; tope?: string; denegado?: string }> }) {
  const { u, a } = await paginaCM();
  const sp = await searchParams;

  // Sin tarjeta propia: acceso de gestión/consulta → enlaces a sus pantallas.
  if (!a.propia) {
    const enlaces = [
      a.ver && { href: "/caja-menor/tablero", label: "Tablero de caja menor" },
      (a.revisar || a.aprobarTope) && { href: "/caja-menor/revision", label: "Bandeja de revisión" },
      a.gestionar && { href: "/caja-menor/registro", label: "Registro de transferencias y reintegros" },
      a.configurar && { href: "/caja-menor/configuracion", label: "Configuración" },
    ].filter((x): x is { href: string; label: string } => !!x);
    return (
      <div className="card"><div className="card-body">
        <p>Su usuario no tiene una tarjeta Bink de caja menor vinculada. Puede entrar a:</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          {enlaces.map((e) => <Link key={e.href} href={e.href} className="btn primary">{e.label}</Link>)}
        </div>
      </div></div>
    );
  }

  const [mi, soportes, reintegros] = await Promise.all([miCajaMenor(u), misSoportes(u), misReintegros(u)]);
  if (!mi) return <div className="card"><div className="card-body"><div className="empty">No se encontró su tarjeta de caja menor.</div></div></div>;
  const { resumen, config } = mi;
  const puedeLegalizar = mi.transferencias.some((t) => t.saldos.comprometido > 0);

  return (
    <>
      {sp.denegado && <div className="alert" role="alert">No tiene acceso a esa sección.</div>}
      {sp.ok && AVISOS[sp.ok] && <div className="alert ok" role="status">{AVISOS[sp.ok]}</div>}
      {sp.dup === "1" && <div className="alert" role="status" style={{ background: "var(--w1-t)", color: "var(--ink)", borderColor: "var(--w1)" }}>Aviso: el NIT y número de ese soporte ya aparecen en otro soporte. Contabilidad lo verificará.</div>}
      {sp.tope === "1" && <div className="alert ok" role="status">El soporte supera el tope de {pesos(config.topeSoporte)}: necesita también la aprobación de Gerencia.</div>}

      <div className="cm-saludo">
        <b>{mi.titular.nombre}</b>
        {!mi.titular.activo && <span className="tag t-w1" style={{ marginLeft: 8 }}>Tarjeta inactiva</span>}
        <span className="cm-nota"> · Plazo para legalizar: {config.plazoDias} días · Tope por soporte: {pesos(config.topeSoporte)}</span>
      </div>

      <div className="kpis" style={{ marginTop: 12 }}>
        <div className="kpi k-w"><div className="klabel">Saldo pendiente</div><div className="kval"><Monto value={resumen.saldoContable} /></div></div>
        <div className="kpi"><div className="klabel">Por legalizar</div><div className="kval"><Monto value={resumen.saldoComprometido} /></div></div>
        <div className="kpi"><div className="klabel">En revisión</div><div className="kval"><Monto value={resumen.enRevision} /></div></div>
        <div className={`kpi ${resumen.nVencidas > 0 ? "k-bad" : "k-ok"}`}><div className="klabel">Vencidas</div><div className="kval">{resumen.nVencidas}</div></div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {puedeLegalizar && <Link href="/caja-menor/legalizar" className="btn primary">Legalizar</Link>}
        {puedeLegalizar && <Link href="/caja-menor/reintegro" className="btn">Registrar reintegro</Link>}
        {!puedeLegalizar && <span className="cm-nota">No tiene saldo por legalizar.</span>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Mis transferencias</div>
        {mi.transferencias.length === 0 ? <div className="empty">Aún no tiene transferencias.</div> : (
          <div className="cm-lista" style={{ padding: 12 }}>
            {mi.transferencias.map((t) => (
              <Link key={t.id} href={`/caja-menor/transferencia/${t.id}`} className={`cm-item cm-enlace${t.estado === "VENCIDA" ? " cm-vencida" : ""}`}>
                <div className="cm-fila">
                  <b>{t.consecutivo}</b>
                  <EstadoTransferenciaTag estado={t.estado} />
                </div>
                <div className="cm-fila">
                  <span className="cm-nota">{fechaCorta(t.fecha)} · {t.concepto}</span>
                  <span className="num">{pesos(t.valor)}</span>
                </div>
                <div className="cm-fila">
                  <span className="cm-nota">
                    {t.estado === "LEGALIZADA" ? "Legalizada"
                      : t.estado === "VENCIDA" ? `Venció el ${fechaCorta(t.fechaVencimiento)}`
                      : t.estado === "EN_REVISION" ? "Esperando revisión de Contabilidad"
                      : `Vence el ${fechaCorta(t.fechaVencimiento)}`}
                  </span>
                  <span className="num"><b>Saldo {pesos(t.saldos.contable)}</b></span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="chart-head">Mis soportes</div>
        {soportes.length === 0 ? <div className="empty">Aún no ha registrado soportes.</div> : (
          <div className="cm-lista" style={{ padding: 12 }}>
            {soportes.map((s) => (
              <div key={s.id} className={`cm-item${s.estado === "RECHAZADO" ? " cm-vencida" : ""}`}>
                <div className="cm-fila">
                  <b>{s.tercero}</b>
                  <EstadoSoporteTag estado={s.estado} />
                </div>
                <div className="cm-fila">
                  <span className="cm-nota">{formatFecha(s.fechaGasto)} · {ETIQUETA_TIPO_SOPORTE[s.tipo as TipoSoporte] ?? s.tipo} · {s.rubro.nombre}</span>
                  <span className="num"><b>{pesos(s.valor)}</b></span>
                </div>
                <div className="cm-nota">
                  Aplicado a: {s.aplicaciones.map((x) => `${x.transferencia.consecutivo} (${pesos(x.valor)})`).join(", ")}
                </div>
                {s.sobreTope && s.estado === "EN_REVISION" && (
                  <div className="cm-nota">Sobre el tope: {s.aprobGerenciaEn ? "Gerencia ya aprobó" : "falta Gerencia"} · {s.aprobContabilidadEn ? "Contabilidad ya aprobó" : "falta Contabilidad"}</div>
                )}
                {s.estado === "RECHAZADO" && (
                  <div className="cm-error">Rechazado{s.rechazadoPor ? ` por ${s.rechazadoPor.nombre}` : ""}{s.rechazadoEn ? ` el ${formatFechaHora(s.rechazadoEn)}` : ""}: {s.motivoRechazo}</div>
                )}
                <div className="cm-fila" style={{ marginTop: 6, justifyContent: "flex-start", gap: 8 }}>
                  {s.archivo && <a className="btn cm-compacto" href={`/api/caja-menor/archivo/soporte/${s.id}`} target="_blank" rel="noopener noreferrer">Ver archivo</a>}
                  {s.estado === "EN_REVISION" && <Link className="btn cm-compacto" href={`/caja-menor/legalizar?soporte=${s.id}`}>Editar</Link>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {reintegros.length > 0 && (
        <div className="card">
          <div className="chart-head">Mis reintegros</div>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>Fecha</th><th>Transferencia</th><th>Referencia</th><th className="r">Valor</th><th>Conciliado</th></tr></thead>
              <tbody>
                {reintegros.map((r) => (
                  <tr key={r.id}>
                    <td>{formatFecha(r.fecha)}</td>
                    <td>{r.transferencia.consecutivo}</td>
                    <td>{r.referencia ?? "—"}</td>
                    <td className="r num">{pesos(r.valor)}</td>
                    <td>{r.conciliado ? <span className="tag t-ok">Sí</span> : <span className="tag t-w1">Pendiente</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
