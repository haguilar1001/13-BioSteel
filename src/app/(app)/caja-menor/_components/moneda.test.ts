import { test } from "node:test";
import assert from "node:assert/strict";
import {
  digitosAntesDe, digitosDeValor, formatearDigitos, limpiarPegado, MAX_DIGITOS_MONTO,
  parsearMonto, posicionTrasDigitos, soloDigitos,
} from "./moneda";

test("formatea con puntos de mil", () => {
  assert.equal(formatearDigitos("1234567"), "1.234.567");
  assert.equal(formatearDigitos("999"), "999");
  assert.equal(formatearDigitos("1000"), "1.000");
  assert.equal(formatearDigitos("1000000"), "1.000.000");
  assert.equal(formatearDigitos(""), "");
});

test("escribir a mano: ignora letras, puntos y comas", () => {
  assert.equal(soloDigitos("1.2a3,4"), "1234");
  assert.equal(formatearDigitos("12,5"), "125");
  assert.equal(soloDigitos("abc"), "");
});

test("pegar: miles y decimales", () => {
  assert.equal(limpiarPegado("1.234.567"), "1234567");
  assert.equal(limpiarPegado("1,234,567"), "1234567");
  assert.equal(limpiarPegado("$ 1.234.567"), "1234567");
  assert.equal(limpiarPegado("$ 1.234.567,00"), "1234567");
  assert.equal(limpiarPegado("1,234,567.50"), "1234567");
  assert.equal(limpiarPegado("45,5"), "45");
  assert.equal(limpiarPegado("1.234"), "1234");
  assert.equal(limpiarPegado("  20000 "), "20000");
});

test("vacío y cero → null", () => {
  assert.equal(parsearMonto(""), null);
  assert.equal(parsearMonto("$"), null);
  assert.equal(parsearMonto("0"), null);
  assert.equal(parsearMonto("1.000"), 1000);
  assert.equal(parsearMonto("007"), 7);
});

test("límite de 12 dígitos", () => {
  assert.equal(soloDigitos("1234567890123456").length, MAX_DIGITOS_MONTO);
  assert.equal(parsearMonto("1234567890123456"), 123456789012);
});

test("valores iniciales", () => {
  assert.equal(digitosDeValor(1500000), "1500000");
  assert.equal(digitosDeValor("45000"), "45000");
  assert.equal(digitosDeValor(null), "");
  assert.equal(digitosDeValor(undefined), "");
});

test("cursor se conserva al insertar puntos", () => {
  // "1.234" con el cursor tras el "1" y se teclea un 9 → raw "19.234"
  const raw = "19.234";
  const n = digitosAntesDe(raw, 2);
  assert.equal(n, 2);
  const f = formatearDigitos(raw);
  assert.equal(f, "19.234");
  assert.equal(posicionTrasDigitos(f, n), 2);
  // se llega a 4 dígitos: "123" + "4" al final → "1.234", cursor al final
  const f2 = formatearDigitos("1234");
  assert.equal(posicionTrasDigitos(f2, digitosAntesDe("1234", 4)), f2.length);
  // "999" con el cursor tras el primer 9 y se teclea 1 → raw "9199" → "9.199", cursor tras 2 dígitos = 3
  const f3 = formatearDigitos("9199");
  assert.equal(f3, "9.199");
  assert.equal(posicionTrasDigitos(f3, digitosAntesDe("9199", 2)), 3);
  assert.equal(posicionTrasDigitos("1.234", 0), 0);
});
