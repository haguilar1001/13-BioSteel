import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calcularKpis, calcularSaldos, diasEntre, estadoTransferencia, hoyBogota, resumirColaborador, siguienteConsecutivo,
  type MovimientosTransferencia, type TransferenciaCalculada,
} from "./saldos";
import {
  ErrorCajaMenor, claveDuplicado, decidirAprobacion, parsear, pesosDesdeTexto, reglaTope, soporteSchema,
  transferenciaSchema, validarAplicaciones, validarRechazo, validarMismoAnio, validarReintegro, validarReversa, type SoporteParaRevision,
} from "./reglas";
import { mimePorBytes, validarBytes } from "./archivos";

const PLAZO = 5;
const TOPE = 150_000;

function t(valor: number, fecha = "2026-12-01"): MovimientosTransferencia {
  return { fecha, valor, aplicaciones: [], reintegros: [] };
}

const soporteBase = (o: Partial<SoporteParaRevision> = {}): SoporteParaRevision => ({
  estado: "EN_REVISION", sobreTope: false, aprobContabilidadPorId: null, aprobGerenciaPorId: null,
  registradoPorId: 10, titularUsuarioId: 10, ...o,
});
const CONTA = 20;
const GERENTE = 30;

describe("criterios de aceptación", () => {
  it("soporte 45.401 + reintegro 4.599 cierran una transferencia de 50.000 en Legalizada tras la aprobación", () => {
    const tr = t(50_000);
    // El titular legaliza y reintegra: queda cubierta, pendiente de Contabilidad.
    tr.aplicaciones.push({ valor: 45_401, estado: "EN_REVISION" });
    tr.reintegros.push({ valor: 4_599 });
    const antes = estadoTransferencia(tr, "2026-12-02", PLAZO);
    assert.equal(antes.saldos.comprometido, 0);
    assert.equal(antes.saldos.contable, 45_401);
    assert.equal(antes.estado, "EN_REVISION");

    // Contabilidad aprueba (no está sobre el tope → APROBADO de una).
    const dec = decidirAprobacion(soporteBase(), "CONTABILIDAD", CONTA);
    assert.equal(dec.nuevoEstado, "APROBADO");
    tr.aplicaciones[0]!.estado = dec.nuevoEstado;
    const despues = estadoTransferencia(tr, "2026-12-20", PLAZO);
    assert.equal(despues.saldos.contable, 0);
    assert.equal(despues.estado, "LEGALIZADA"); // aunque ya pasó el plazo
  });

  it("soporte de 180.000 sin justificación no se guarda", () => {
    assert.throws(() => reglaTope(180_000, TOPE, undefined), ErrorCajaMenor);
    assert.throws(() => reglaTope(180_000, TOPE, "corto"), ErrorCajaMenor);
    assert.deepEqual(reglaTope(180_000, TOPE, "Compra urgente de insumos para cirugía"), { sobreTope: true });
    assert.deepEqual(reglaTope(150_000, TOPE, undefined), { sobreTope: false }); // el tope es inclusivo
  });

  it("soporte de 180.000 necesita Gerencia y Contabilidad (en cualquier orden, personas distintas)", () => {
    // Contabilidad primero: sigue en revisión.
    const s1 = soporteBase({ sobreTope: true });
    const d1 = decidirAprobacion(s1, "CONTABILIDAD", CONTA);
    assert.deepEqual(d1, { campo: "CONTABILIDAD", nuevoEstado: "EN_REVISION" });
    const d2 = decidirAprobacion({ ...s1, aprobContabilidadPorId: CONTA }, "GERENCIA", GERENTE);
    assert.deepEqual(d2, { campo: "GERENCIA", nuevoEstado: "APROBADO" });

    // Gerencia primero.
    const g1 = decidirAprobacion(s1, "GERENCIA", GERENTE);
    assert.equal(g1.nuevoEstado, "EN_REVISION");
    assert.equal(decidirAprobacion({ ...s1, aprobGerenciaPorId: GERENTE }, "CONTABILIDAD", CONTA).nuevoEstado, "APROBADO");

    // La misma persona no da las dos.
    assert.throws(() => decidirAprobacion({ ...s1, aprobContabilidadPorId: 99 }, "GERENCIA", 99), ErrorCajaMenor);
    // Gerencia no aprueba soportes bajo el tope.
    assert.throws(() => decidirAprobacion(soporteBase(), "GERENCIA", GERENTE), ErrorCajaMenor);
    // Gerencia rechaza uno sobre el tope (queda RECHAZADO), pero no uno bajo el tope.
    assert.doesNotThrow(() => validarRechazo(s1, "GERENCIA", GERENTE));
    assert.throws(() => validarRechazo(soporteBase(), "GERENCIA", GERENTE), ErrorCajaMenor);
  });

  it("una transferencia de más de 150.000 se registra sin restricción", () => {
    const d = parsear(transferenciaSchema, { titularId: 1, fecha: "2026-12-01", valor: "2.500.000", concepto: "Cirugía Clínica del Caribe" });
    assert.equal(d.valor, 2_500_000);
  });

  it("un soporte rechazado devuelve el saldo", () => {
    const tr = t(100_000);
    tr.aplicaciones.push({ valor: 60_000, estado: "EN_REVISION" });
    assert.equal(calcularSaldos(tr).comprometido, 40_000);
    tr.aplicaciones[0]!.estado = "RECHAZADO";
    const s = calcularSaldos(tr);
    assert.equal(s.comprometido, 100_000);
    assert.equal(s.contable, 100_000);
    assert.equal(estadoTransferencia(tr, "2026-12-02", PLAZO).estado, "PENDIENTE");
  });

  it("una transferencia sin soportes pasa a Vencida a los 5 días", () => {
    const tr = t(80_000, "2026-12-01");
    assert.equal(estadoTransferencia(tr, "2026-12-01", PLAZO).estado, "PENDIENTE");
    assert.equal(estadoTransferencia(tr, "2026-12-05", PLAZO).estado, "PENDIENTE"); // 4 días
    const v = estadoTransferencia(tr, "2026-12-06", PLAZO); // 5 días
    assert.equal(v.estado, "VENCIDA");
    assert.equal(v.fechaVencimiento, "2026-12-06");
    assert.equal(v.diasTranscurridos, 5);
  });
});

describe("estados", () => {
  it("Parcial: tiene soporte o reintegro pero queda saldo", () => {
    const tr = t(50_000);
    tr.reintegros.push({ valor: 10_000 });
    assert.equal(estadoTransferencia(tr, "2026-12-02", PLAZO).estado, "PARCIAL");
  });
  it("Parcial con plazo vencido = Vencida", () => {
    const tr = t(50_000);
    tr.aplicaciones.push({ valor: 20_000, estado: "APROBADO" });
    assert.equal(estadoTransferencia(tr, "2026-12-10", PLAZO).estado, "VENCIDA");
  });
  it("En revisión no se vuelve Vencida (falta Contabilidad, no el titular)", () => {
    const tr = t(50_000);
    tr.aplicaciones.push({ valor: 50_000, estado: "EN_REVISION" });
    assert.equal(estadoTransferencia(tr, "2027-01-30", PLAZO).estado, "EN_REVISION");
  });
  it("Legalizada solo con reintegro total", () => {
    const tr = t(30_000);
    tr.reintegros.push({ valor: 30_000 });
    assert.equal(estadoTransferencia(tr, "2026-12-02", PLAZO).estado, "LEGALIZADA");
  });
  it("días calendario cruzando el fin de año", () => {
    assert.equal(diasEntre("2026-12-29", "2027-01-03"), 5);
  });
  it("hoy en Bogotá: a las 23:30 del 10-dic en Colombia ya es 11-dic en UTC", () => {
    assert.equal(hoyBogota(new Date("2026-12-11T04:30:00Z")), "2026-12-10");
    assert.equal(hoyBogota(new Date("2026-12-11T05:00:00Z")), "2026-12-11");
  });
});

describe("aplicaciones de un soporte", () => {
  const disp = new Map([[1, 30_000], [2, 50_000]]);
  it("reparte entre varias transferencias del mismo titular", () => {
    assert.doesNotThrow(() => validarAplicaciones(70_000, [{ transferenciaId: 1, valor: 30_000 }, { transferenciaId: 2, valor: 40_000 }], disp));
  });
  it("la suma debe igualar el valor", () => {
    assert.throws(() => validarAplicaciones(70_000, [{ transferenciaId: 1, valor: 30_000 }], disp), /suma aplicada/);
  });
  it("no deja el comprometido negativo", () => {
    assert.throws(() => validarAplicaciones(35_000, [{ transferenciaId: 1, valor: 35_000 }], disp), /supera el saldo/);
  });
  it("rechaza transferencias de otro titular (no están en el mapa) y repetidas", () => {
    assert.throws(() => validarAplicaciones(10_000, [{ transferenciaId: 9, valor: 10_000 }], disp), /no es suya/);
    assert.throws(() => validarAplicaciones(20_000, [{ transferenciaId: 1, valor: 10_000 }, { transferenciaId: 1, valor: 10_000 }], disp), /dos veces/);
  });
});

describe("reintegros, revisión y reversa", () => {
  it("un reintegro no puede superar el comprometido", () => {
    assert.doesNotThrow(() => validarReintegro(4_599, 4_599));
    assert.throws(() => validarReintegro(4_600, 4_599), ErrorCajaMenor);
    assert.throws(() => validarReintegro(1, 0), ErrorCajaMenor);
  });
  it("nadie revisa su propio soporte", () => {
    assert.throws(() => decidirAprobacion(soporteBase({ titularUsuarioId: CONTA }), "CONTABILIDAD", CONTA), /propio/);
    assert.throws(() => validarRechazo(soporteBase({ registradoPorId: CONTA, titularUsuarioId: null }), "CONTABILIDAD", CONTA), /propio/);
  });
  it("solo se reversa un aprobado; un aprobado no se vuelve a aprobar", () => {
    assert.doesNotThrow(() => validarReversa(soporteBase({ estado: "APROBADO" }), CONTA));
    assert.throws(() => validarReversa(soporteBase(), CONTA), ErrorCajaMenor);
    assert.throws(() => decidirAprobacion(soporteBase({ estado: "APROBADO" }), "CONTABILIDAD", CONTA), ErrorCajaMenor);
  });
});

describe("reversa propia y año de la transferencia", () => {
  it("nadie reversa un soporte propio", () => {
    assert.throws(() => validarReversa(soporteBase({ estado: "APROBADO", titularUsuarioId: CONTA }), CONTA), /propio/);
    assert.throws(() => validarReversa(soporteBase({ estado: "APROBADO", registradoPorId: CONTA, titularUsuarioId: null }), CONTA), /propio/);
  });
  it("la fecha de una transferencia no cambia de año", () => {
    assert.doesNotThrow(() => validarMismoAnio("2026-12-31", "2026-01-02", "CM-2026-0001"));
    assert.throws(() => validarMismoAnio("2027-01-02", "2026-12-30", "CM-2026-0001"), /no cambia de año/);
  });
});

describe("entradas", () => {
  it("pesos desde texto", () => {
    assert.equal(pesosDesdeTexto("$ 45.401"), 45_401);
    assert.equal(pesosDesdeTexto("45401"), 45_401);
    assert.equal(pesosDesdeTexto("45.401,00"), 45_401);
    assert.equal(pesosDesdeTexto("45,5"), null);
    assert.equal(pesosDesdeTexto("-3"), null);
    assert.equal(pesosDesdeTexto("0"), null);
  });
  it("clave de duplicado normaliza NIT y número", () => {
    assert.equal(claveDuplicado("900.123.456-7", "fe 123"), "9001234567|FE123");
    assert.equal(claveDuplicado("900123456-7", ""), null);
  });
  it("soporte: factura sin número ni CUFE es válida; fecha inválida no", () => {
    const base = { tipo: "FACTURA_ELECTRONICA", rubroId: 1, fechaGasto: "2026-12-09", valor: "20000", tercero: "Taxi", terceroDoc: "123456",
      detalle: "Traslado a clínica", aplicaciones: [{ transferenciaId: 1, valor: 20000 }] };
    const d = parsear(soporteSchema, { ...base, numero: "", cufe: "" });
    assert.equal(d.numero, undefined);
    assert.throws(() => parsear(soporteSchema, { ...base, fechaGasto: "2026-02-30" }), ErrorCajaMenor);
  });
  it("consecutivo CM-AAAA-NNNN sin saltos, por máximo numérico", () => {
    assert.equal(siguienteConsecutivo(2026, []), "CM-2026-0001");
    assert.equal(siguienteConsecutivo(2026, ["CM-2026-0001", "CM-2026-0002", "CM-2025-0099"]), "CM-2026-0003");
    assert.equal(siguienteConsecutivo(2026, ["CM-2026-9999", "CM-2026-10000"]), "CM-2026-10001");
  });
  it("archivos por bytes mágicos", () => {
    assert.equal(mimePorBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
    assert.equal(mimePorBytes(Buffer.from("MZ ejecutable")), null);
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
    assert.equal(validarBytes(pdf, "../../factura \"x\".pdf").nombreArchivo, "factura _x.pdf");
    assert.throws(() => validarBytes(Buffer.from("%PDF-1.4 /Encrypt %%EOF"), "a.pdf"), /cifrado/);
    assert.throws(() => validarBytes(Buffer.from("<html>"), "a.jpg"), /Formato no permitido/);
  });
});

describe("tablero", () => {
  it("resumen por colaborador y KPIs coinciden", () => {
    const hoy = "2026-12-11";
    const mk = (id: number, fecha: string, m: MovimientosTransferencia): TransferenciaCalculada =>
      ({ ...estadoTransferencia(m, hoy, PLAZO), id, consecutivo: `CM-2026-000${id}`, fecha, titularId: 7 });
    const a = t(50_000, "2026-12-01"); a.aplicaciones.push({ valor: 45_401, estado: "APROBADO" }); a.reintegros.push({ valor: 4_599 });
    const b = t(100_000, "2026-12-02"); // vencida
    const c = t(30_000, "2026-12-10"); c.aplicaciones.push({ valor: 10_000, estado: "EN_REVISION" });
    const ts = [mk(1, "2026-12-01", a), mk(2, "2026-12-02", b), mk(3, "2026-12-10", c)];
    const r = resumirColaborador(7, ts);
    assert.equal(r.transferido, 180_000);
    assert.equal(r.legalizadoAprobado, 45_401);
    assert.equal(r.reintegrado, 4_599);
    assert.equal(r.saldoContable, 130_000);
    assert.equal(r.saldoComprometido, 120_000);
    assert.equal(r.nVencidas, 1);
    assert.equal(r.valorVencido, 100_000);
    assert.equal(r.masAntiguaSinLegalizar?.consecutivo, "CM-2026-0002");
    const k = calcularKpis(ts);
    assert.equal(k.pendiente, r.saldoContable);
    assert.equal(k.enRevision, 10_000);
  });
});
