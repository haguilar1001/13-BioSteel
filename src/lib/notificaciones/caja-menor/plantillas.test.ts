import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { armarCorreo, esc, fechaCorta, pesos, type LoteParaCorreo } from "./plantillas";
import type { DatosCorteSemanal, DatosFondoAviso, DatosReposicionAviso, DatosSoporteAviso, DatosTransferenciaAviso } from "@/lib/negocio/caja-menor/avisos-reglas";

const BASE = "https://app.ejemplo.co/";
const dest = { para: ["a@x.co"], cc: [] as string[] };
const MALO = `<script>alert("x")</script> & 'o'`;

const tr = (id: number, o: Partial<DatosTransferenciaAviso> = {}): DatosTransferenciaAviso => ({
  transferenciaId: id, consecutivo: `CM-2026-000${id}`, titularId: 3, titular: "Karina Rueda", fecha: "2026-12-01", valor: 500_000,
  concepto: "Anticipo", fechaVencimiento: "2026-12-06", saldoPorLegalizar: 320_000, diasParaVencer: -1, ...o,
});
const so = (o: Partial<DatosSoporteAviso> = {}): DatosSoporteAviso => ({
  soporteId: 41, titularId: 3, titular: "Karina Rueda", tipoSoporte: "Factura", valor: 900_000, fechaGasto: "2026-12-05", tercero: "Ferretería Sol",
  rubro: "Mantenimiento", justificacion: "Urgente", transferencias: [{ consecutivo: "CM-2026-0001", valorAplicado: 900_000, saldoPorLegalizar: 900_000 }],
  tieneArchivo: true, ...o,
});
const fo = (o: Partial<DatosFondoAviso> = {}): DatosFondoAviso => ({
  fondoId: 7, fondo: "Cali", ciudad: "Cali", titularId: 3, titular: "Karina Rueda", monto: 1_000_000, umbralPct: 70, gastadoNoRepuesto: 750_000,
  disponible: 250_000, pctUsado: 75, semaforo: "AVISO", aprobadoSinReposicion: 600_000, ...o,
});
const rp = (o: Partial<DatosReposicionAviso> = {}): DatosReposicionAviso => ({
  reposicionId: 12, consecutivo: "RP-2026-003", estado: "SOLICITADA", fondoId: 7, fondo: "Cali", ciudad: "Cali", esPrincipal: false, titularId: 3, titular: "Karina Rueda",
  total: 600_000, nSoportes: 4, solicitadaPor: "Karina Rueda", observacion: null, disponibleFondo: 250_000, ...o,
});
const lote = (tipo: LoteParaCorreo["tipo"], datos: unknown[]): LoteParaCorreo => ({
  tipo, unidades: datos.map((d) => ({ datos: d as DatosTransferenciaAviso, fecha: "2026-12-11" })), destinatarios: dest,
});

describe("plantillas de correo de caja menor", () => {
  it("formatos y escape", () => {
    assert.equal(esc(MALO), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;o&#39;");
    assert.equal(fechaCorta("2026-12-05"), "05/12/2026");
    assert.match(pesos(1234567), /^\$ 1\.234\.567$/);
  });
  it("nueva transferencia: un correo para varias unidades, con enlace a legalizar", () => {
    const c = armarCorreo(lote("NUEVA_TRANSFERENCIA", [tr(1), tr(2)]), BASE);
    assert.match(c.asunto, /2 nuevas transferencias por \$ 1\.000\.000/);
    assert.match(c.html, /https:\/\/app\.ejemplo\.co\/caja-menor\/legalizar/);
    assert.doesNotMatch(c.html, /co\/\/caja-menor/);
    assert.match(c.texto, /CM-2026-0001/);
    assert.match(c.texto, /CM-2026-0002/);
  });
  it("por vencer y vencida: textos y color distintos", () => {
    const pv = armarCorreo(lote("POR_VENCER", [tr(1, { diasParaVencer: 1 })]), BASE);
    assert.match(pv.asunto, /por vencer/);
    assert.match(pv.html, /Vence mañana/);
    const v = armarCorreo(lote("VENCIDA", [tr(1, { diasParaVencer: -2 }), tr(2, { diasParaVencer: 0 })]), BASE);
    assert.match(v.asunto, /2 transferencias vencidas/);
    assert.match(v.html, /Venció hace 2 días/);
    assert.match(v.html, /Venció hoy/);
    assert.match(v.html, /copia a Contabilidad/);
  });
  it("sobre el tope: justificación escapada, imagen como enlace (no adjunta)", () => {
    const c = armarCorreo(lote("SOBRE_TOPE", [so({ justificacion: MALO, titular: MALO })]), BASE);
    assert.doesNotMatch(c.html, /<script>/);
    assert.match(c.html, /&lt;script&gt;/);
    assert.match(c.html, /\/api\/caja-menor\/archivo\/soporte\/41/);
    assert.match(c.html, /\/caja-menor\/revision/);
    const sin = armarCorreo(lote("SOBRE_TOPE", [so({ tieneArchivo: false })]), BASE);
    assert.doesNotMatch(sin.html, /archivo\/soporte/);
  });
  it("rechazado: motivo escapado y saldo que vuelve", () => {
    const c = armarCorreo(lote("SOPORTE_RECHAZADO", [so({ motivo: MALO })]), BASE);
    assert.doesNotMatch(c.html, /<script>/);
    assert.match(c.html, /saldo por legalizar \$ 900\.000/);
    assert.match(c.texto, /Motivo: <script>/); // el texto plano no necesita escape
  });
  it("corte semanal: tabla en el orden recibido, con total", () => {
    const d: DatosCorteSemanal = {
      fechaCorte: "2026-12-14", totalPendiente: 150_000, totalVencido: 100_000,
      filas: [
        { titularId: 1, titular: "Beto <b>", saldoPendiente: 100_000, saldoPorLegalizar: 100_000, nVencidas: 1, valorVencido: 100_000, masAntigua: { consecutivo: "CM-1", fecha: "2026-11-01", dias: 43 } },
        { titularId: 2, titular: "Ana", saldoPendiente: 50_000, saldoPorLegalizar: 50_000, nVencidas: 0, valorVencido: 0, masAntigua: null },
      ],
    };
    const c = armarCorreo(lote("CORTE_SEMANAL", [d]), BASE);
    assert.ok(c.html.indexOf("Beto &lt;b&gt;") < c.html.indexOf("Ana"));
    assert.match(c.html, /43 días/);
    assert.match(c.html, /Total/);
    assert.match(c.asunto, /14\/12\/2026/);
  });
  it("fondo en umbral: aviso con enlace a solicitar la reposición; agotado y sin nada por reponer cambian", () => {
    const c = armarCorreo(lote("FONDO_UMBRAL", [fo({ fondo: MALO })]), BASE);
    assert.match(c.asunto, /llegó al 75 %/);
    assert.doesNotMatch(c.html, /<script>/);
    assert.match(c.html, /https:\/\/app\.ejemplo\.co\/caja-menor\/reposiciones\/nueva\?fondo=7/);
    assert.match(c.html, /Solicitar reposición/);
    assert.match(c.texto, /disponible \$ 250\.000/);
    const ag = armarCorreo(lote("FONDO_UMBRAL", [fo({ semaforo: "AGOTADO", disponible: 0, pctUsado: 100, aprobadoSinReposicion: 0 })]), BASE);
    assert.match(ag.asunto, /está agotado/);
    assert.match(ag.html, /Fondo de caja menor agotado/);
    assert.match(ag.html, /\/caja-menor\/fondos\/7/);
    assert.doesNotMatch(ag.html, /reposiciones\/nueva/);
  });
  it("reposición solicitada: va a Contabilidad con el enlace a la reposición y la regla de aprobación", () => {
    const c = armarCorreo(lote("REPOSICION_SOLICITADA", [rp({ observacion: MALO, solicitadaPor: MALO })]), BASE);
    assert.match(c.asunto, /RP-2026-003 por aprobar \(Cali, \$ 600\.000\)/);
    assert.doesNotMatch(c.html, /<script>/);
    assert.match(c.html, /&lt;script&gt;/);
    assert.match(c.html, /\/caja-menor\/reposiciones\/12/);
    assert.match(c.html, /Nadie aprueba la reposición de su propio fondo/);
    assert.match(c.texto, /600\.000/);
  });
  it("reposición del fondo principal avisa que la paga la empresa", () => {
    const c = armarCorreo(lote("REPOSICION_SOLICITADA", [rp({ esPrincipal: true, fondo: "Barranquilla principal" })]), BASE);
    assert.match(c.html, /la paga la empresa/);
  });
  it("reposición aprobada y pagada: textos propios; el pago muestra fecha, valor, origen y referencia", () => {
    const ap = armarCorreo(lote("REPOSICION_APROBADA", [rp({ estado: "APROBADA" })]), BASE);
    assert.match(ap.asunto, /aprobada/);
    assert.match(ap.html, /pendiente de pago/);
    const pg = armarCorreo(lote("REPOSICION_PAGADA", [rp({ estado: "PAGADA", disponibleFondo: 1_000_000, pago: { fecha: "2026-12-10", valor: 600_000, referencia: MALO, origen: "CUENTA_BANCARIA" } })]), BASE);
    assert.match(pg.asunto, /pagada/);
    assert.match(pg.html, /10\/12\/2026/);
    assert.match(pg.html, /Cuenta bancaria de la empresa/);
    assert.doesNotMatch(pg.html, /<script>/);
    assert.match(pg.html, /\/caja-menor\/fondos\/7/);
    assert.match(pg.texto, /Referencia: <script>/); // texto plano sin escape
  });
  it("reposición rechazada: motivo escapado y enlace para solicitar de nuevo", () => {
    const c = armarCorreo(lote("REPOSICION_RECHAZADA", [rp({ estado: "RECHAZADA", motivo: MALO })]), BASE);
    assert.match(c.asunto, /rechazada/);
    assert.doesNotMatch(c.html, /<script>/);
    assert.match(c.html, /Motivo del rechazo/);
    assert.match(c.html, /reposiciones\/nueva\?fondo=7/);
    assert.match(c.texto, /Motivo: <script>/);
    assert.match(c.html, /#B42318/);
  });
});
