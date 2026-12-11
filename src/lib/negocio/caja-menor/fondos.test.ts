// Pruebas de la lógica pura de fondos fijos y reposiciones (sin base de datos).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calcularArqueoFondo, calcularArqueoPrincipal, calcularSaldoFondo, esElegibleParaReposicion, formatoReposicion, pagoReposicionSchema,
  saldoFondoPrincipal, semaforoFondo, siguienteNumeroReposicion, validarAnulacionReposicion, validarAprobacionReposicion,
  validarFueraDeReposicion, validarGastoEnFondo, validarGastosReposicion, validarPagoReposicion, validarRechazoReposicion,
  type GastoFondo, type GastoParaArqueo, type GastoParaReposicion,
} from "./fondos-reglas";
import { avisoFondoUmbral, avisoReposicion, resolverDestinatarios, type DatosFondoAviso, type DatosReposicionAviso } from "./avisos-reglas";
import { ErrorCajaMenor, parsear, reciboSchema, soporteSchema } from "./reglas";
import type { TransferenciaParaCorte } from "./reportes";

const g = (valor: number, estado: GastoFondo["estado"], rep: GastoFondo["reposicion"] = null): GastoFondo => ({ valor, estado, reposicion: rep });

describe("saldo y semáforo de un fondo", () => {
  it("disponible = monto − (en revisión + aprobados no repuestos); rechazados y repuestos no cuentan", () => {
    const s = calcularSaldoFondo(300_000, 70, [
      g(50_000, "EN_REVISION"), g(40_000, "APROBADO"), g(30_000, "APROBADO", { estado: "SOLICITADA" }),
      g(20_000, "APROBADO", { estado: "APROBADA" }), g(99_000, "RECHAZADO"), g(100_000, "APROBADO", { estado: "PAGADA" }),
    ]);
    assert.equal(s.enRevision, 50_000);
    assert.equal(s.aprobadoSinReposicion, 40_000);
    assert.equal(s.enReposicion, 50_000);
    assert.equal(s.repuesto, 100_000);
    assert.equal(s.gastadoNoRepuesto, 140_000);
    assert.equal(s.disponible, 160_000);
    assert.equal(s.pctUsado, 46);
    assert.equal(s.semaforo, "OK");
  });

  it("umbral 70 %: 209.999 de 300.000 es OK; 210.000 es AVISO; 300.000 es AGOTADO", () => {
    assert.equal(semaforoFondo(300_000, 209_999, 70), "OK");
    assert.equal(semaforoFondo(300_000, 210_000, 70), "AVISO");
    assert.equal(semaforoFondo(300_000, 300_000, 70), "AGOTADO");
  });
});

describe("cupo del fondo", () => {
  const ciudad = { activo: true, titularId: 7, esPrincipal: false, nombre: "Santa Marta" };
  it("un gasto que deja el disponible en 0 pasa; uno que lo deja negativo se rechaza", () => {
    assert.deepEqual(validarGastoEnFondo(ciudad, 7, 50_000, 50_000), { avisos: [] });
    assert.throws(() => validarGastoEnFondo(ciudad, 7, 50_001, 50_000), /supera el disponible/);
  });
  it("fondo ajeno, inexistente o inactivo", () => {
    assert.throws(() => validarGastoEnFondo(ciudad, 8, 1, 100), /no está a su cargo/);
    assert.throws(() => validarGastoEnFondo(null, 7, 1, 100), /no existe/);
    assert.throws(() => validarGastoEnFondo({ ...ciudad, activo: false }, 7, 1, 100), /inactivo/);
  });
  it("el fondo principal no bloquea: avisa", () => {
    const r = validarGastoEnFondo({ ...ciudad, esPrincipal: true, nombre: "Principal" }, 7, 10, 5);
    assert.equal(r.avisos.length, 1);
  });
});

describe("imputación del gasto (esquemas)", () => {
  const base = { tipo: "CUENTA_COBRO", rubroId: 1, fechaGasto: "2026-12-01", valor: 10_000, tercero: "Taxi", terceroDoc: "123456", detalle: "Taxi a clínica" };
  it("a fondo sin aplicaciones, o a transferencias; ni ambos ni ninguno", () => {
    assert.equal(parsear(soporteSchema, { ...base, fondoId: "3" }).fondoId, 3);
    assert.deepEqual(parsear(soporteSchema, { ...base, fondoId: "3" }).aplicaciones, []);
    assert.throws(() => parsear(soporteSchema, { ...base, fondoId: 3, aplicaciones: [{ transferenciaId: 1, valor: 10_000 }] }), /no a ambos/);
    assert.throws(() => parsear(soporteSchema, base), /transferencia/);
    const rec = { ciudad: "Cali", fecha: "2026-12-01", pagadoA: "Taxi", tipoId: "CC", numeroId: "123456", concepto: "Taxi", rubroId: 1, valor: 10_000 };
    assert.equal(parsear(reciboSchema, { ...rec, fondoId: 2 }).fondoId, 2);
    assert.throws(() => parsear(reciboSchema, rec), /transferencia/);
  });
});

describe("reposiciones: consecutivo y elegibles", () => {
  it("RP-AAAA-NNN, máximo + 1", () => {
    assert.equal(formatoReposicion(2026, 1), "RP-2026-001");
    assert.equal(formatoReposicion(2027, 1234), "RP-2027-1234");
    assert.equal(siguienteNumeroReposicion(null), 1);
    assert.equal(siguienteNumeroReposicion(41), 42);
  });
  const gp = (p: Partial<GastoParaReposicion> & { id: number }): GastoParaReposicion => ({ estado: "APROBADO", reposicionId: null, fondoId: 1, esAnticipo: false, valor: 1000, ...p });
  it("ciudad: solo aprobados del fondo sin reposición; principal: además legalizaciones de anticipos", () => {
    const ciudad = { id: 1, esPrincipal: false };
    const principal = { id: 9, esPrincipal: true };
    assert.equal(esElegibleParaReposicion(gp({ id: 1 }), ciudad), true);
    assert.equal(esElegibleParaReposicion(gp({ id: 2, estado: "EN_REVISION" }), ciudad), false);
    assert.equal(esElegibleParaReposicion(gp({ id: 3, reposicionId: 5 }), ciudad), false);
    assert.equal(esElegibleParaReposicion(gp({ id: 4, fondoId: null, esAnticipo: true }), ciudad), false);
    assert.equal(esElegibleParaReposicion(gp({ id: 4, fondoId: null, esAnticipo: true }), principal), true);
    assert.equal(esElegibleParaReposicion(gp({ id: 5, fondoId: 1 }), principal), false);
  });
  it("validarGastosReposicion suma y rechaza ajenos, no aprobados, repetidos y vacío", () => {
    const f = { id: 1, esPrincipal: false };
    const gs = [gp({ id: 1, valor: 100 }), gp({ id: 2, valor: 50 }), gp({ id: 3, estado: "EN_REVISION" }), gp({ id: 4, fondoId: 2 }), gp({ id: 5, reposicionId: 9 })];
    assert.equal(validarGastosReposicion([1, 2], gs, f).total, 150);
    assert.throws(() => validarGastosReposicion([], gs, f), /No hay gastos/);
    assert.throws(() => validarGastosReposicion([1, 1], gs, f), /dos veces/);
    assert.throws(() => validarGastosReposicion([3], gs, f), /no está aprobado/);
    assert.throws(() => validarGastosReposicion([4], gs, f), /no es un gasto de este fondo/);
    assert.throws(() => validarGastosReposicion([5], gs, f), /otra reposición/);
  });
});

describe("reposiciones: transiciones", () => {
  const r = { estado: "SOLICITADA" as const, solicitadaPorId: 10, responsableUsuarioId: 10 };
  it("aprobar: solo solicitada y por otra persona", () => {
    assert.throws(() => validarAprobacionReposicion(r, 10), /otra persona/);
    assert.doesNotThrow(() => validarAprobacionReposicion(r, 20));
    assert.throws(() => validarAprobacionReposicion({ ...r, estado: "APROBADA" }, 20), /solicitadas/);
    assert.throws(() => validarAprobacionReposicion({ ...r, solicitadaPorId: 20 }, 20), /otra persona/);
  });
  it("rechazar solo solicitada", () => {
    assert.doesNotThrow(() => validarRechazoReposicion(r));
    assert.throws(() => validarRechazoReposicion({ ...r, estado: "PAGADA" }), /solicitadas/);
  });
  it("anular: la responsable solo en solicitada; Contabilidad también aprobada; nunca pagada", () => {
    assert.doesNotThrow(() => validarAnulacionReposicion(r, 10, false));
    assert.throws(() => validarAnulacionReposicion({ ...r, estado: "APROBADA" }, 10, false), /solo Contabilidad/);
    assert.doesNotThrow(() => validarAnulacionReposicion({ ...r, estado: "APROBADA" }, 30, true));
    assert.throws(() => validarAnulacionReposicion(r, 30, false), /no existe/);
    assert.throws(() => validarAnulacionReposicion({ ...r, estado: "PAGADA" }, 30, true), /pagada/);
    assert.throws(() => validarAnulacionReposicion({ ...r, estado: "ANULADA" }, 30, true), /cerrada/);
  });
  it("pagar: aprobada, valor = total, fecha válida; nunca desde la tarjeta madre; no la propia", () => {
    const rp = { estado: "APROBADA" as const, total: 250_000, fechaSolicitud: "2026-12-05", solicitadaPorId: 20, responsableUsuarioId: 30, titularUsuarioId: 31 };
    const p = parsear(pagoReposicionSchema, { fechaPago: "2026-12-06", valor: "250000" });
    assert.equal(p.origenPago, "CUENTA_BANCARIA");
    assert.doesNotThrow(() => validarPagoReposicion(rp, p, "2026-12-10", 99));
    assert.throws(() => validarPagoReposicion({ ...rp, estado: "SOLICITADA" }, p, "2026-12-10", 99), /aprobada/);
    assert.throws(() => validarPagoReposicion(rp, { ...p, valor: 249_999 }, "2026-12-10", 99), /igual al total/);
    assert.throws(() => validarPagoReposicion(rp, { ...p, fechaPago: "2026-12-11" }, "2026-12-10", 99), /futura/);
    assert.throws(() => validarPagoReposicion(rp, { ...p, fechaPago: "2026-12-04" }, "2026-12-10", 99), /anterior/);
    // Ninguna reposición (ciudad o principal) se paga desde la tarjeta madre.
    assert.throws(() => validarPagoReposicion(rp, { ...p, origenPago: "TARJETA_MADRE" }, "2026-12-10", 99), /tarjeta madre/);
    // Nadie paga la de su propio fondo (responsable actual o al solicitar) ni la que solicitó.
    for (const u of [20, 30, 31]) assert.throws(() => validarPagoReposicion(rp, p, "2026-12-10", u), /otra persona/);
  });
  it("un soporte en reposición no se reversa", () => {
    assert.throws(() => validarFueraDeReposicion({ consecutivo: "RP-2026-001" }), (e: unknown) => e instanceof ErrorCajaMenor && /RP-2026-001/.test(e.message));
    assert.doesNotThrow(() => validarFueraDeReposicion(null));
  });
});

const ga = (valor: number, estado: GastoParaArqueo["estado"], fechaGasto: string, reposicion: GastoParaArqueo["reposicion"] = null): GastoParaArqueo =>
  ({ valor, estado, fechaGasto, reposicion });

describe("arqueo de un fondo de ciudad", () => {
  it("monto = saldo tarjeta + gastos no repuestos (ejemplo a mano)", () => {
    // Santa Marta $300.000. Gastó 120.000 (aprobado, en reposición solicitada), 80.000 (aprobado sin reposición),
    // 30.000 (en revisión), 70.000 (repuesto el 5-dic). Le transfirieron 70.000 de reposición → tarjeta = 300 − 230 = 70.000.
    const gastos = [
      ga(120_000, "APROBADO", "2026-12-02", { estado: "SOLICITADA", fechaPago: null }),
      ga(80_000, "APROBADO", "2026-12-03"),
      ga(30_000, "EN_REVISION", "2026-12-04"),
      ga(70_000, "APROBADO", "2026-12-01", { estado: "PAGADA", fechaPago: "2026-12-05" }),
      ga(10_000, "RECHAZADO", "2026-12-04"),
    ];
    const a = calcularArqueoFondo(300_000, 70_000, gastos, "2026-12-10");
    assert.deepEqual([a.enRevision, a.aprobadoSinReposicion, a.enReposicion, a.gastosNoRepuestos], [30_000, 80_000, 120_000, 230_000]);
    assert.equal(a.cuadra, true);
    assert.equal(a.diferencia, 0);
    // Al 4-dic la reposición del 5-dic no estaba pagada: tarjeta tenía 0 y lo repuesto cuenta como en reposición.
    const a4 = calcularArqueoFondo(300_000, 0, gastos, "2026-12-04");
    assert.equal(a4.gastosNoRepuestos, 300_000);
    assert.equal(a4.cuadra, true);
    assert.equal(calcularArqueoFondo(300_000, 60_000, gastos, "2026-12-10").diferencia, -10_000);
  });
});

describe("arqueo del fondo principal (ejemplo armado a mano)", () => {
  // Tarjeta madre con fondo de $3.000.000.
  // - Anticipo a Ana 500.000 (1-dic): legalizó 300.000 aprobados + 50.000 en revisión, reintegró 20.000 → pendiente 180.000.
  //   La empresa ya repuso 100.000 de lo aprobado (RP pagada el 6-dic); 200.000 aprobados siguen sin reponer.
  // - Anticipo a Beto 200.000 (8-dic), sin movimientos → pendiente 200.000.
  // - Gastos directos del principal: 150.000 aprobados sin reponer, 40.000 en revisión, 60.000 repuestos.
  // Salidas de la tarjeta: 500 + 200 + 150 + 40 + 60 = 950; entradas: reintegro 20 + reposiciones 100 + 60 = 180.
  // Saldo tarjeta = 3.000 − 950 + 180 = 2.230.000.
  // Cuentas: 2.230 + pendiente (180 + 200) + legalizados no repuestos 200 + directos 150 + 40 = 3.000 ✓
  const anticipos: TransferenciaParaCorte[] = [
    {
      id: 1, consecutivo: "CM-2026-0001", titularId: 1, fecha: "2026-12-01", valor: 500_000,
      aplicaciones: [{ valor: 100_000, estado: "APROBADO", fechaGasto: "2026-12-02" }, { valor: 200_000, estado: "APROBADO", fechaGasto: "2026-12-03" },
        { valor: 50_000, estado: "EN_REVISION", fechaGasto: "2026-12-04" }],
      reintegros: [{ valor: 20_000, fecha: "2026-12-04" }],
    },
    { id: 2, consecutivo: "CM-2026-0002", titularId: 2, fecha: "2026-12-08", valor: 200_000, aplicaciones: [], reintegros: [] },
  ];
  const legalizaciones = [
    ga(100_000, "APROBADO", "2026-12-02", { estado: "PAGADA", fechaPago: "2026-12-06" }),
    ga(200_000, "APROBADO", "2026-12-03"),
  ];
  const directos = [
    ga(150_000, "APROBADO", "2026-12-05", { estado: "SOLICITADA", fechaPago: null }),
    ga(40_000, "EN_REVISION", "2026-12-07"),
    ga(60_000, "APROBADO", "2026-12-01", { estado: "PAGADA", fechaPago: "2026-12-06" }),
    ga(9_000, "RECHAZADO", "2026-12-07"),
  ];
  it("cuadra al 10-dic con saldo de tarjeta 2.230.000", () => {
    const a = calcularArqueoPrincipal({ corte: "2026-12-10", monto: 3_000_000, saldoTarjeta: 2_230_000, anticipos, legalizaciones, directos });
    assert.equal(a.anticiposPendientes, 380_000);
    assert.equal(a.anticiposLegalizadosNoRepuestos, 200_000);
    assert.equal(a.gastosDirectosNoRepuestos, 150_000);
    assert.equal(a.gastosDirectosEnRevision, 40_000);
    assert.equal(a.totalCuentas, 3_000_000);
    assert.equal(a.cuadra, true);
  });
  it("al 5-dic (antes de las reposiciones y del anticipo de Beto)", () => {
    // Salidas hasta el 5-dic: 500 + 150 + 60 = 710 (el directo de 40.000 es del 7-dic); entradas: 20 → tarjeta 2.310.000.
    // Pendiente Ana al 5-dic: 500 − 300 − 20 = 180; legalizados no repuestos 300 (la RP se pagó el 6); directos 150 + 60.
    const a = calcularArqueoPrincipal({ corte: "2026-12-05", monto: 3_000_000, saldoTarjeta: 2_310_000, anticipos, legalizaciones, directos });
    assert.deepEqual([a.anticiposPendientes, a.anticiposLegalizadosNoRepuestos, a.gastosDirectosNoRepuestos, a.gastosDirectosEnRevision], [180_000, 300_000, 210_000, 0]);
    assert.equal(a.cuadra, true);
  });
  it("faltante: diferencia negativa", () => {
    const a = calcularArqueoPrincipal({ corte: "2026-12-10", monto: 3_000_000, saldoTarjeta: 2_200_000, anticipos, legalizaciones, directos });
    assert.equal(a.diferencia, -30_000);
    assert.equal(a.cuadra, false);
  });
  it("semáforo del principal: disponible = saldo teórico de la tarjeta", () => {
    const a = calcularArqueoPrincipal({ corte: "2026-12-10", monto: 3_000_000, saldoTarjeta: 0, anticipos, legalizaciones, directos });
    const s = saldoFondoPrincipal(3_000_000, 70, a);
    assert.equal(s.disponible, 2_230_000);
    assert.equal(s.semaforo, "OK");
  });
});

describe("avisos de fondos", () => {
  const d: DatosFondoAviso = {
    fondoId: 3, fondo: "Santa Marta", ciudad: "Santa Marta", titularId: 7, titular: "Yeraldin", monto: 300_000, umbralPct: 70,
    gastadoNoRepuesto: 250_000, disponible: 50_000, pctUsado: 83, semaforo: "AVISO", aprobadoSinReposicion: 0,
  };
  it("FONDO_UMBRAL una vez por ciclo; nada si está OK", () => {
    const u = avisoFondoUmbral(d, 2, "2026-12-01", "2026-12-10")!;
    assert.equal(u.clave, "FONDO_UMBRAL:F3-C2:2026-12-01");
    assert.equal(avisoFondoUmbral(d, 2, "2026-12-01", "2026-12-11")!.clave, u.clave);
    assert.notEqual(avisoFondoUmbral(d, 3, "2026-12-12", "2026-12-15")!.clave, u.clave);
    assert.equal(avisoFondoUmbral({ ...d, semaforo: "OK" }, 2, "2026-12-01", "2026-12-10"), null);
  });
  it("destinatarios: solicitada a Contabilidad; el resto a la responsable", () => {
    const correos = { colaborador: "y@x.co", contabilidad: ["c@x.co"], gerencia: ["g@x.co"] };
    assert.deepEqual(resolverDestinatarios("REPOSICION_SOLICITADA", correos).para, ["c@x.co"]);
    for (const t of ["REPOSICION_APROBADA", "REPOSICION_PAGADA", "REPOSICION_RECHAZADA", "FONDO_UMBRAL"] as const) {
      assert.deepEqual(resolverDestinatarios(t, correos).para, ["y@x.co"]);
    }
    const r = { reposicionId: 5, titularId: 7 } as DatosReposicionAviso;
    assert.equal(avisoReposicion("REPOSICION_PAGADA", r, "2026-12-10").clave, "REPOSICION_PAGADA:RP5:2026-12-10");
  });
});
