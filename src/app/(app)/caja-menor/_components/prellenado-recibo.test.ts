import { test } from "node:test";
import assert from "node:assert/strict";
import { armarQueryRecibo, depurarPrellenado, leerPrellenadoRecibo, type ContextoPrellenado } from "./prellenado-recibo";

const ctx: ContextoPrellenado = { saldos: new Map([[3, 50000], [5, 20000]]), fondosIds: new Set([7]), rubrosActivos: new Set([2]), hoy: "2026-12-11" };
const leer = (q: string) => leerPrellenadoRecibo(Object.fromEntries(new URLSearchParams(q)));

test("ida y vuelta con transferencias, valores y textos", () => {
  const q = armarQueryRecibo({
    aplicaciones: [{ transferenciaId: 3, valor: 30000 }, { transferenciaId: 5, valor: 10000 }],
    valor: 40000, rubroId: 2, fecha: "2026-12-10", pagadoA: "Taxis & Cía ñ", numeroId: "900.123-4", concepto: "Taxi aeropuerto",
  });
  const p = leer(q);
  assert.deepEqual(p.aplicaciones, [{ transferenciaId: 3, valor: 30000 }, { transferenciaId: 5, valor: 10000 }]);
  assert.equal(p.valor, 40000);
  assert.equal(p.pagadoA, "Taxis & Cía ñ");
  assert.equal(p.concepto, "Taxi aeropuerto");
  assert.equal(p.fecha, "2026-12-10");
});

test("con fondo no viajan transferencias; vacío da querystring vacío", () => {
  assert.equal(armarQueryRecibo({ fondoId: 7, aplicaciones: [{ transferenciaId: 3, valor: 1 }] }), "fondo=7");
  assert.equal(armarQueryRecibo({ aplicaciones: [] }), "");
});

test("lectura tolerante: basura se ignora y ?transferencia=ID sigue valiendo", () => {
  const p = leer("t=abc,3:xx,3:5,-1:4&valor=-5&fecha=ayer&rubro=0&transferencia=5");
  assert.deepEqual(p.aplicaciones, [{ transferenciaId: 3, valor: 0 }, { transferenciaId: 5, valor: 0 }]);
  assert.equal(p.valor, undefined);
  assert.equal(p.fecha, undefined);
  assert.equal(p.rubroId, undefined);
});

test("depurar: descarta lo ajeno, recorta al saldo y limpia fecha futura", () => {
  const p = depurarPrellenado(
    { fondoId: 99, aplicaciones: [{ transferenciaId: 3, valor: 80000 }, { transferenciaId: 8, valor: 1000 }], rubroId: 9, fecha: "2027-01-01" }, ctx);
  assert.equal(p.fondoId, undefined);
  assert.deepEqual(p.aplicaciones, [{ transferenciaId: 3, valor: 50000 }]);
  assert.equal(p.rubroId, undefined);
  assert.equal(p.fecha, undefined);
});

test("depurar: fondo propio gana sobre transferencias", () => {
  const p = depurarPrellenado({ fondoId: 7, aplicaciones: [{ transferenciaId: 3, valor: 1 }], rubroId: 2, fecha: "2026-12-11" }, ctx);
  assert.equal(p.fondoId, 7);
  assert.deepEqual(p.aplicaciones, []);
  assert.equal(p.rubroId, 2);
  assert.equal(p.fecha, "2026-12-11");
});
