import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  limpiarMonto, parseFechaMDY, cantidadesSospechosas,
  normalizaBodega, mapaInstalacionPorBodega, resolverInstalacion,
  agregarVentas, construirNanMeses, type FilaVenta,
} from "./importar-ventas";

describe("limpiarMonto (ventas)", () => {
  it("limpia formato con $ y separadores", () => {
    assert.equal(limpiarMonto("$1,716,357.00"), 1716357);
    assert.equal(limpiarMonto("2565530"), 2565530);
  });
  it("acepta number y valores vacíos", () => {
    assert.equal(limpiarMonto(214706), 214706);
    assert.equal(limpiarMonto(""), 0);
    assert.equal(limpiarMonto(null), 0);
    assert.equal(limpiarMonto("abc"), 0);
  });
  it("paréntesis = negativo", () => assert.equal(limpiarMonto("(1500)"), -1500));

  // El libro se lee con raw:false, así que una celda con formato de porcentaje
  // llega como texto "200%" aunque su valor real sea 2. Sin esta regla la
  // cantidad se multiplica por cien: es lo que infló las unidades de 2026.
  describe("celdas con formato de porcentaje", () => {
    it("1 unidad formateada como porcentaje", () => assert.equal(limpiarMonto("100%"), 1));
    it("2 unidades", () => assert.equal(limpiarMonto("200%"), 2));
    it("4 unidades", () => assert.equal(limpiarMonto("400%"), 4));
    it("con separador de miles", () => assert.equal(limpiarMonto("1,500%"), 15));
    it("no toca las celdas normales", () => assert.equal(limpiarMonto("200"), 200));
  });
});

describe("cantidadesSospechosas (columna Cantidad ×100)", () => {
  const cant = (ns: number[]) => ns.map((cantidad) => ({ cantidad }));
  // Un archivo real: unidades sueltas, casi nunca redondas.
  const normal = cant([1, 2, 1, 6, 3, 14, 2, 1, 1, 4, 8, 2, 1, 5, 1, 2, 3, 1, 1, 2, 100, 200]);
  // Uno con la columna inflada: TODO múltiplo de 100.
  const inflado = cant([100, 200, 100, 600, 300, 1400, 200, 100, 100, 400, 800, 200,
    100, 500, 100, 200, 300, 100, 100, 200, 100, 300]);

  it("un archivo normal pasa", () => assert.equal(cantidadesSospechosas(normal), null));
  it("un archivo inflado se detiene", () => {
    const r = cantidadesSospechosas(inflado);
    assert.ok(r);
    assert.equal(r.conCantidad, 22);
    assert.equal(r.multiplos, 22);
  });
  it("los ceros no cuentan", () => assert.equal(cantidadesSospechosas(cant([0, 0, 0, 100, 200])), null));
  it("pocos renglones no alcanzan para acusar", () =>
    assert.equal(cantidadesSospechosas(cant([100, 200, 300])), null));
  it("una minoría redonda no basta", () =>
    assert.equal(cantidadesSospechosas(cant([...Array(19).fill(1), 100, 200, 300])), null));
});

describe("parseFechaMDY", () => {
  it("lee M/D/AA americano", () => {
    assert.deepEqual(parseFechaMDY("8/11/26"), { ms: Date.UTC(2026, 7, 11), anio: 2026, mes: 8 });
  });
  it("rechaza basura", () => assert.equal(parseFechaMDY("no es fecha"), null));
});

// Instalación de Consumos: el reporte de ventas solo trae el NOMBRE de la
// bodega (no el código), así que se cruza por descripción normalizada contra
// el mismo catálogo InvBodega de Compras/Osteosíntesis.
describe("normalizaBodega", () => {
  it("mayúsculas, sin tildes, espacios simples", () => {
    assert.equal(normalizaBodega("bodega   cAmpbéll"), "BODEGA CAMPBELL");
  });
});

// El reporte de SIESA trae la lista de precios a veces como código ("4") y a
// veces ya resuelta como nombre ("SOAT"), según el mes. Sin normalizar, la
// misma lista aparecía DOS veces en el filtro de Consumos —una por código y
// otra por nombre— con la utilidad partida entre las dos filas. Se arregla
// dentro de agregarVentas (no con un parche aparte sobre lo ya guardado: ese
// parche se deshacía solo en el siguiente recálculo, porque escribirAgregados
// reconstruye VentaItemIps entero cada vez).
describe("agregarVentas — normaliza la lista de precios (código → nombre)", () => {
  const fila = (over: Partial<FilaVenta>): FilaVenta => ({
    nro: "FET-1", tipo: "FET", aprobada: true, ms: Date.UTC(2026, 0, 15),
    anio: 2026, mes: 1, ips: "CLINICA X", suc: "", bod: "", notas: "TORNILLO", conv: "", proc: "", linea: "",
    subtotal: 100, costo: 60, cliente: "CLINICA X", nit: "900", marca: "1003 - SAMPEDRO",
    referencia: "REF1", cantidad: 1, lista: "",
    ...over,
  });

  it("código y nombre de la misma lista se funden en una sola fila", () => {
    const filas = [fila({ nro: "FET-1", lista: "4" }), fila({ nro: "FET-2", lista: "SOAT" })];
    const agg = agregarVentas(filas, [], new Set());
    assert.equal(agg.porItemIps.length, 1);
    assert.equal(agg.porItemIps[0]!.lista, "SOAT");
    assert.equal(agg.porItemIps[0]!.valor, 200);
    assert.equal(agg.porItemIps[0]!.cantidad, 2);
  });

  it("dos listas distintas NO se mezclan", () => {
    const filas = [fila({ nro: "FET-1", lista: "4" }), fila({ nro: "FET-2", lista: "5" })];
    const agg = agregarVentas(filas, [], new Set());
    assert.equal(agg.porItemIps.length, 2);
    assert.deepEqual(new Set(agg.porItemIps.map((f) => f.lista)), new Set(["SOAT", "ARL"]));
  });

  it("una lista sin catálogo (código desconocido) queda tal cual", () => {
    const agg = agregarVentas([fila({ lista: "777" })], [], new Set());
    assert.equal(agg.porItemIps[0]!.lista, "777");
  });
});

// Las NDC (notas crédito de descuento, usadas hasta octubre 2025) SON venta: su
// valor —negativo en el reporte— resta de la venta neta, igual que las NAN.
// Antes se ignoraban (TIPOS_VENTA sin NDC) y los meses de 2025 salían en bruto.
describe("agregarVentas — las NDC netean la venta", () => {
  const base = (over: Partial<FilaVenta>): FilaVenta => ({
    nro: "FET-1", tipo: "FET", aprobada: true, ms: Date.UTC(2025, 5, 10),
    anio: 2025, mes: 6, ips: null, suc: "", bod: "", notas: "", conv: "", proc: "", linea: "2011 - FIJACIÓN EXTERNA",
    subtotal: 1000, costo: 0, cliente: "CLINICA X", nit: "900", marca: "(sin marca)",
    referencia: "R1", cantidad: 1, lista: "",
    ...over,
  });

  it("una NDC con valor negativo resta del neto del año", () => {
    const filas = [base({ nro: "FET-1", subtotal: 1000 }), base({ nro: "NDC-1", tipo: "NDC", subtotal: -300 })];
    const agg = agregarVentas(filas, [], new Set());
    assert.equal(agg.netoPorAnio.get(2025), 700);
  });

  it("a la NDC no se le calcula nota crédito paramétrica (solo FET): netea su valor crudo", () => {
    const filas = [base({ nro: "NDC-9", tipo: "NDC", subtotal: -500 })];
    const agg = agregarVentas(filas, [], new Set());
    assert.equal(agg.netoPorAnio.get(2025), -500);
  });
});

describe("mapaInstalacionPorBodega + resolverInstalacion", () => {
  const catalogo = [
    { descripcion: "BODEGA CAMPBELL", instalacion: 101 },
    { descripcion: "CONSIGNACION VALLESALUD", instalacion: 102 },
    { descripcion: "APROVECHAMIENTO CAMPBELL", instalacion: 106 },
    { descripcion: "PRESTAMO VALLESALUD SUR", instalacion: 104 },
    { descripcion: "BODEGA SAN FERNANDO", instalacion: 101 },
    { descripcion: "BODEGA UNDIDAD MEDICA TRAUMA DEL VALLE", instalacion: 101 },
    { descripcion: "BODEGA VALLE SALUD NORTE", instalacion: 101 },
    { descripcion: "BODEGA VALLE  SALUD SUR", instalacion: 101 },
  ];
  const mapa = mapaInstalacionPorBodega(catalogo);

  it("cruza exacto (insensible a mayúsculas/tildes)", () => {
    assert.equal(resolverInstalacion("Bodega Campbell", mapa), 101);
    assert.equal(resolverInstalacion("CONSIGNACION VALLESALUD", mapa), 102);
    assert.equal(resolverInstalacion("aprovechamiento campbell", mapa), 106);
    assert.equal(resolverInstalacion("PRESTAMO VALLESALUD SUR", mapa), 104);
  });

  // Los 4 nombres de VentaDoc.bod que no calzan letra por letra contra su
  // nombre en el catálogo (verificado el 2026-09-09 contra las 70 bodegas
  // reales de ventas: estos 4 son los únicos que necesitan alias).
  it("resuelve los 4 alias conocidos de ventas", () => {
    assert.equal(resolverInstalacion("SEDE SAN FERNANDO", mapa), 101);
    assert.equal(resolverInstalacion("UNIDAD MEDICA TRAUMA DEL VALLE", mapa), 101);
    assert.equal(resolverInstalacion("VALLE SALUD SEDE NORTE", mapa), 101);
    assert.equal(resolverInstalacion("VALLE SALUD SEDE SUR", mapa), 101);
    // Con tilde, como llega el dato real ("Notas ítem" del reporte no siempre la trae, pero la bodega sí).
    assert.equal(resolverInstalacion("UNIDAD MÉDICA TRAUMA DEL VALLE", mapa), 101);
  });

  it("una bodega que no está en el catálogo ni en los alias vuelve null", () => {
    assert.equal(resolverInstalacion("BODEGA NUEVA SIN CATALOGAR", mapa), null);
  });

  it("bodega vacía vuelve null", () => {
    assert.equal(resolverInstalacion("", mapa), null);
  });
});

describe("agregarVentas por partes (sedes de Campbell)", () => {
  const f = (o: Partial<FilaVenta>): FilaVenta => ({
    nro: "FET-1", tipo: "FET", aprobada: true, ms: Date.UTC(2026, 10, 20), anio: 2026, mes: 11,
    ips: "CAMPBELL", suc: "FUNDACION CAMPBELL SOAT", bod: "", notas: "", conv: "LA PREVISORA", proc: "",
    linea: "2002 - TRAUMA", subtotal: 1000, costo: 100, cliente: "FUNDACION CAMPBELL", nit: null,
    marca: "M", referencia: "R", cantidad: 1, lista: "", ...o,
  });
  const params = [{ ips: "CAMPBELL", concepto: "MOS", pct: 0.45, ini: 0, fin: Date.UTC(2099, 0, 1) }];
  const neto = (a: ReturnType<typeof agregarVentas>) => a.porCliente.reduce((s, c) => s + c.valor, 0);

  it("las partes suman el total aunque la devolución quede fuera de la parte", () => {
    const parteA = [f({}), f({ nro: "FET-2", suc: "SOLEDAD JOSE MEJIA" })];
    // Devolución de otro mes: anula el descuento de FET-2 pero vive en la otra parte.
    const parteB = [f({ nro: "NAN-1", tipo: "NAN", fbd: "FET-2", subtotal: -200, ms: Date.UTC(2026, 11, 1), mes: 12 })];
    const todas = [...parteA, ...parteB];
    const nan = construirNanMeses(todas);
    const total = neto(agregarVentas(todas, params, new Set()));
    const partes = neto(agregarVentas(parteA, params, new Set(), new Map(), nan)) + neto(agregarVentas(parteB, params, new Set(), new Map(), nan));
    assert.equal(total, 550 + 1000 - 200);
    assert.equal(partes, total);
  });
});
