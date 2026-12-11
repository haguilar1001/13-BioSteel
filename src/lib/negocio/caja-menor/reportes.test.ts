// Pruebas de la lógica pura de los reportes de caja menor (sin base de datos).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agruparGastoPorRubro, calcularAntiguedad, calcularArqueo, esMesValido, hojasArqueo, hojasGastoRubro, movimientosConciliacion,
  periodoDe, rangoAntiguedad, rangoMes, resumirConciliacion, saldoACorte, type TransferenciaParaCorte,
} from "./reportes";
import { calcularSaldos, hoyBogota } from "./saldos";

const t = (p: Partial<TransferenciaParaCorte> & Pick<TransferenciaParaCorte, "id" | "titularId" | "fecha" | "valor">): TransferenciaParaCorte => ({
  consecutivo: `CM-2026-${String(p.id).padStart(4, "0")}`, aplicaciones: [], reintegros: [], ...p,
});
const titulares = [
  { id: 1, nombre: "Ana", esTarjetaMadre: false },
  { id: 2, nombre: "Beto", esTarjetaMadre: false },
  { id: 3, nombre: "Contabilidad", esTarjetaMadre: true },
];

describe("rangos de antigüedad", () => {
  it("límites 8/9, 15/16 y 30/31", () => {
    assert.deepEqual([0, 8, 9, 15, 16, 30, 31, 400].map(rangoAntiguedad), [0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it("cuenta días calendario de Bogotá, no UTC: 8 días de 2026-12-02 a 2026-12-10 va en 0–8", () => {
    const ts = [t({ id: 1, titularId: 1, fecha: "2026-12-02", valor: 100 }), t({ id: 2, titularId: 1, fecha: "2026-12-01", valor: 50 })];
    const a = calcularAntiguedad(ts, titulares, "2026-12-10");
    assert.deepEqual(a.filas[0]!.rangos, [100, 50, 0, 0]); // 8 días y 9 días
    assert.equal(a.filas[0]!.maxDias, 9);
  });

  it("a las 23:30 de Bogotá (04:30 UTC del día siguiente) 'hoy' sigue siendo el día de Colombia", () => {
    const hoy = hoyBogota(new Date("2026-12-11T04:30:00Z")); // 10-dic 23:30 en Bogotá
    assert.equal(hoy, "2026-12-10");
    const a = calcularAntiguedad([t({ id: 1, titularId: 1, fecha: "2026-12-02", valor: 10 })], titulares, hoy);
    assert.equal(a.filas[0]!.maxDias, 8);
    assert.deepEqual(a.filas[0]!.rangos, [10, 0, 0, 0]);
  });

  it("solo cuenta saldo > 0 a la fecha y reparte por transferencia", () => {
    const ts = [
      t({ id: 1, titularId: 1, fecha: "2026-10-01", valor: 1000, aplicaciones: [{ valor: 1000, estado: "APROBADO", fechaGasto: "2026-10-05" }] }), // legalizada
      t({ id: 2, titularId: 1, fecha: "2026-10-01", valor: 400 }), // 70 días
      t({ id: 3, titularId: 2, fecha: "2026-11-20", valor: 300, aplicaciones: [{ valor: 100, estado: "APROBADO", fechaGasto: "2026-11-25" }] }), // 20 días, saldo 200
      t({ id: 4, titularId: 2, fecha: "2026-12-20", valor: 999 }), // posterior al corte
    ];
    const a = calcularAntiguedad(ts, titulares, "2026-12-10");
    assert.deepEqual(a.filas.map((f) => [f.nombre, f.total]), [["Ana", 400], ["Beto", 200]]);
    assert.deepEqual(a.filas[0]!.rangos, [0, 0, 0, 400]);
    assert.deepEqual(a.filas[1]!.rangos, [0, 0, 200, 0]);
    assert.deepEqual(a.totales.rangos, [0, 0, 200, 400]);
    assert.equal(a.totales.total, 600);
  });
});

describe("arqueo", () => {
  const ts = [
    t({ id: 1, titularId: 1, fecha: "2026-11-01", valor: 500_000, aplicaciones: [{ valor: 200_000, estado: "APROBADO", fechaGasto: "2026-11-10" }, { valor: 50_000, estado: "EN_REVISION", fechaGasto: "2026-11-11" }, { valor: 30_000, estado: "RECHAZADO", fechaGasto: "2026-11-12" }] }),
    t({ id: 2, titularId: 1, fecha: "2026-12-01", valor: 300_000, reintegros: [{ valor: 100_000, fecha: "2026-12-05" }] }),
    t({ id: 3, titularId: 2, fecha: "2026-12-03", valor: 150_000, aplicaciones: [{ valor: 150_000, estado: "APROBADO", fechaGasto: "2026-12-04" }] }),
    t({ id: 4, titularId: 3, fecha: "2026-12-09", valor: 80_000 }),
  ];

  it("saldoACorte = valor − aprobados − reintegros (revisión y rechazados no restan)", () => {
    assert.deepEqual(saldoACorte(ts[0]!, "2026-12-10"), { aprobado: 200_000, reintegrado: 0, saldo: 300_000 });
    assert.deepEqual(saldoACorte(ts[1]!, "2026-12-10"), { aprobado: 0, reintegrado: 100_000, saldo: 200_000 });
  });

  it("coincide con el saldo contable de saldos.ts (el del tablero) cuando las fechas no excluyen nada", () => {
    for (const x of ts) {
      const contable = calcularSaldos({ fecha: x.fecha, valor: x.valor, aplicaciones: x.aplicaciones.map((a) => ({ valor: a.valor, estado: a.estado as "APROBADO" })), reintegros: x.reintegros }).contable;
      assert.equal(saldoACorte(x, "2026-12-10").saldo, contable);
    }
  });

  it("el total por legalizar es la suma de los saldos por colaborador", () => {
    const a = calcularArqueo(ts, titulares, "2026-12-10");
    assert.deepEqual(a.filas.map((f) => [f.nombre, f.saldo]), [["Ana", 500_000], ["Contabilidad", 80_000], ["Beto", 0]]);
    assert.equal(a.totales.saldo, a.filas.reduce((s, f) => s + f.saldo, 0));
    assert.equal(a.totales.saldo, 580_000);
    assert.equal(a.totales.transferido, 1_030_000);
    assert.equal(a.totales.legalizado + a.totales.reintegrado + a.totales.saldo, a.totales.transferido);
  });

  it("a una fecha pasada ignora transferencias, soportes y reintegros posteriores", () => {
    const a = calcularArqueo(ts, titulares, "2026-12-02");
    assert.deepEqual(a.filas.map((f) => [f.nombre, f.saldo]), [["Ana", 800_000 - 200_000]]);
  });

  it("tarjeta madre: diferencia = digitado − saldo del sistema; null si no se digita", () => {
    assert.equal(calcularArqueo(ts, titulares, "2026-12-10").diferencia, null);
    const a = calcularArqueo(ts, titulares, "2026-12-10", 100_000);
    assert.equal(a.saldoTarjetaMadreSistema, 80_000);
    assert.equal(a.diferencia, 20_000);
    assert.equal(hojasArqueo(a)[0]!.filas.at(-1)![5], 580_000);
  });
});

describe("gasto por rubro", () => {
  const soportes = [
    { fechaGasto: "2026-01-15", valor: 100, rubro: "Transporte", cuentaSiesa: "5135" },
    { fechaGasto: "2026-01-20", valor: 50, rubro: "Transporte", cuentaSiesa: "5135" },
    { fechaGasto: "2026-02-03", valor: 400, rubro: "Papelería", cuentaSiesa: "5195" },
    { fechaGasto: "2026-02-04", valor: 25, rubro: "Transporte", cuentaSiesa: "5135" },
    { fechaGasto: "2025-12-31", valor: 10, rubro: "Transporte", cuentaSiesa: "5135" },
  ];

  it("periodo por mes y por año", () => {
    assert.equal(periodoDe("2026-02-03", "mes"), "2026-02");
    assert.equal(periodoDe("2026-02-03", "anio"), "2026");
  });

  it("agrupa por rubro y mes; los totales cuadran", () => {
    const g = agruparGastoPorRubro(soportes, "mes", "2025-12-01", "2026-02-28");
    assert.deepEqual(g.periodos, ["2025-12", "2026-01", "2026-02"]);
    assert.deepEqual(g.filas.map((f) => [f.rubro, f.total, f.nSoportes]), [["Papelería", 400, 1], ["Transporte", 185, 4]]);
    assert.deepEqual(g.filas[1]!.porPeriodo, { "2026-01": 150, "2026-02": 25, "2025-12": 10 });
    assert.equal(g.total, 585);
    assert.equal(g.total, Object.values(g.totalPorPeriodo).reduce((s, v) => s + v, 0));
    assert.equal(g.total, g.filas.reduce((s, f) => s + f.total, 0));
  });

  it("agrupa por año", () => {
    const g = agruparGastoPorRubro(soportes, "anio", "2025-01-01", "2026-12-31");
    assert.deepEqual(g.periodos, ["2025", "2026"]);
    assert.deepEqual(g.totalPorPeriodo, { "2025": 10, "2026": 575 });
  });

  it("sin soportes: tabla vacía y total 0; el Excel lleva la fila TOTAL", () => {
    const g = agruparGastoPorRubro([], "mes", "2026-01-01", "2026-01-31");
    assert.equal(g.total, 0);
    assert.deepEqual(g.filas, []);
    assert.equal(hojasGastoRubro(g)[0]!.filas.length, 1);
  });
});

describe("conciliación del mes", () => {
  it("rango de mes con febrero y bisiesto", () => {
    assert.deepEqual(rangoMes("2026-02"), { desde: "2026-02-01", hasta: "2026-02-28" });
    assert.deepEqual(rangoMes("2028-02"), { desde: "2028-02-01", hasta: "2028-02-29" });
    assert.deepEqual(rangoMes("2026-12"), { desde: "2026-12-01", hasta: "2026-12-31" });
    assert.equal(esMesValido("2026-13"), false);
    assert.throws(() => rangoMes("2026-1"));
  });

  it("marca la conciliación según el origen y suma el resumen", () => {
    const base = { id: 1, consecutivo: "CM-2026-0001", titularId: 1, fecha: "2026-12-01", valor: 100, refBink: null, concepto: "x", tieneComprobante: false, registradaEn: new Date(), diasTranscurridos: 9, fechaVencimiento: "2026-12-06", diasParaVencer: -4 };
    const sal = { valor: 100, enRevision: 0, aprobado: 100, reintegrado: 0, comprometido: 0, contable: 0, soportesVigentes: 1 };
    const m = movimientosConciliacion(
      [
        { ...base, origen: "MANUAL", estado: "LEGALIZADA", saldos: sal, titular: "Ana" },
        { ...base, id: 2, consecutivo: "CM-2026-0002", origen: "EXTRACTO", estado: "PENDIENTE", saldos: { ...sal, aprobado: 0, contable: 100, comprometido: 100 }, titular: "Ana" },
        { ...base, id: 3, consecutivo: "CM-2026-0003", origen: "SALDO_INICIAL", estado: "VENCIDA", saldos: sal, titular: "Ana" },
      ],
      [{ fecha: "2026-12-05", valor: 40, referencia: null, conciliado: false, titular: "Ana", transferencia: "CM-2026-0002" }],
    );
    assert.deepEqual(m.map((x) => [x.tipo, x.conciliacion]), [["Saldo inicial", "No aplica"], ["Transferencia", "Sin conciliar"], ["Transferencia", "Conciliado"], ["Reintegro", "Sin conciliar"]]);
    const r = resumirConciliacion(m);
    assert.deepEqual(r, { transferido: 200, reintegrado: 40, nSinConciliar: 2, valorSinConciliar: 140, nMovimientos: 4 });
  });
});
