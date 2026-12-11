import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numeroEnLetras, valorEnLetras } from "./valor-en-letras";
import {
  ErrorCajaMenor, formatoRecibo, formatoRelacion, parsear, reciboSchema, relacionSchema, siguienteNumeroRecibo,
  ErrorRelacionGrande, MAX_BYTES_ADJUNTOS_PDF_RELACION, MAX_SOPORTES_RELACION, validarTamanoPdfRelacion,
  validarAnulacionRecibo, validarFueraDeRelacion, validarSoportesRelacion, type ReciboParaAnular,
} from "./reglas";
import { exigirImagen, validarBytes, validarFirmaPng } from "./archivos";
import {
  agruparAvisos, avisoCorteSemanal, avisoNuevaTransferencia, avisoSobreTope, decidirReintentoAviso, type DatosSoporteAviso, avisosDeVencimiento, claveAviso, diaSemana, esDiaDeCorte,
  lunesDeSemana, resolverDestinatarios, VENTANA_DIAS_VENCIDA, type FilaAvisoReservada, type FilaCorteSemanal, type TransferenciaParaAviso,
} from "./avisos-reglas";
import { estadoTransferencia, sumarDias } from "./saldos";
import { pngPrueba } from "./png-prueba";


describe("valor en letras (es-CO)", () => {
  const casos: [number, string][] = [
    [1, "Un peso m/cte."],
    [2, "Dos pesos m/cte."],
    [15, "Quince pesos m/cte."],
    [16, "Dieciséis pesos m/cte."],
    [21, "Veintiún pesos m/cte."],
    [22, "Veintidós pesos m/cte."],
    [31, "Treinta y un pesos m/cte."],
    [100, "Cien pesos m/cte."],
    [101, "Ciento un pesos m/cte."],
    [115, "Ciento quince pesos m/cte."],
    [500, "Quinientos pesos m/cte."],
    [999, "Novecientos noventa y nueve pesos m/cte."],
    [1000, "Mil pesos m/cte."],
    [1001, "Mil un pesos m/cte."],
    [20_000, "Veinte mil pesos m/cte."],
    [21_000, "Veintiún mil pesos m/cte."],
    [31_000, "Treinta y un mil pesos m/cte."],
    [45_401, "Cuarenta y cinco mil cuatrocientos un pesos m/cte."],
    [100_000, "Cien mil pesos m/cte."],
    [101_000, "Ciento un mil pesos m/cte."],
    [150_000, "Ciento cincuenta mil pesos m/cte."],
    [180_000, "Ciento ochenta mil pesos m/cte."],
    [999_999, "Novecientos noventa y nueve mil novecientos noventa y nueve pesos m/cte."],
    [1_000_000, "Un millón de pesos m/cte."],
    [1_500_000, "Un millón quinientos mil pesos m/cte."],
    [2_000_000, "Dos millones de pesos m/cte."],
    [3_783_973, "Tres millones setecientos ochenta y tres mil novecientos setenta y tres pesos m/cte."],
    [21_000_000, "Veintiún millones de pesos m/cte."],
    [100_000_001, "Cien millones un pesos m/cte."],
    [1_000_000_000, "Mil millones de pesos m/cte."],
    [2_000_000_000, "Dos mil millones de pesos m/cte."],
    [2_500_000_000, "Dos mil quinientos millones de pesos m/cte."],
    [1_001_000_000, "Mil un millones de pesos m/cte."],
    [999_999_999_999, "Novecientos noventa y nueve mil novecientos noventa y nueve millones novecientos noventa y nueve mil novecientos noventa y nueve pesos m/cte."],
  ];
  for (const [n, txt] of casos) it(`${n} → ${txt}`, () => assert.equal(valorEnLetras(n), txt));

  it("sin apócope para contar", () => {
    assert.equal(numeroEnLetras(21), "veintiuno");
    assert.equal(numeroEnLetras(0), "cero");
  });
  it("fuera de rango o no entero lanza", () => {
    assert.throws(() => valorEnLetras(-1), RangeError);
    assert.throws(() => valorEnLetras(1.5), RangeError);
    assert.throws(() => valorEnLetras(1_000_000_000_000), RangeError);
  });
});

describe("recibo: consecutivo, esquema y anulación", () => {
  it("RCM-000001, sin saltos (máximo + 1)", () => {
    assert.equal(formatoRecibo(1), "RCM-000001");
    assert.equal(formatoRecibo(1234567), "RCM-1234567");
    assert.equal(siguienteNumeroRecibo(null), 1);
    assert.equal(siguienteNumeroRecibo(41), 42);
  });
  it("esquema: CC/NIT, firmó el colaborador y aplicaciones", () => {
    const base = {
      ciudad: "Barranquilla", fecha: "2026-12-09", pagadoA: "Taxi placa ABC123", tipoId: "CC", numeroId: "1.234.567",
      concepto: "Taxi a la Clínica", rubroId: "3", valor: "$ 20.000", aplicaciones: [{ transferenciaId: 1, valor: 20000 }],
    };
    const d = parsear(reciboSchema, { ...base, firmoColaborador: "on" });
    assert.equal(d.valor, 20000);
    assert.equal(d.firmoColaborador, true);
    assert.equal(parsear(reciboSchema, base).firmoColaborador, false);
    assert.throws(() => parsear(reciboSchema, { ...base, tipoId: "TI" }), /CC o NIT/);
    assert.throws(() => parsear(reciboSchema, { ...base, numeroId: "<script>" }), /identificación/);
    assert.throws(() => parsear(reciboSchema, { ...base, aplicaciones: [] }), /transferencia/);
  });
  const r = (o: Partial<ReciboParaAnular>): ReciboParaAnular => ({
    estado: "VIGENTE", estadoSoporte: "EN_REVISION", enRelacion: false, esDuenio: true, puedeRevisar: false, ...o,
  });
  it("anular: dueño o Contabilidad; no aprobado ni en relación ni ya anulado", () => {
    validarAnulacionRecibo(r({}));
    validarAnulacionRecibo(r({ esDuenio: false, puedeRevisar: true }));
    validarAnulacionRecibo(r({ estadoSoporte: "RECHAZADO" }));
    assert.throws(() => validarAnulacionRecibo(r({ esDuenio: false })), /no existe/);
    assert.throws(() => validarAnulacionRecibo(r({ estado: "ANULADO" })), /ya está anulado/);
    assert.throws(() => validarAnulacionRecibo(r({ estadoSoporte: "APROBADO" })), /reversar/);
    assert.throws(() => validarAnulacionRecibo(r({ enRelacion: true, estadoSoporte: "APROBADO" })), /relación/);
  });
});

describe("firma PNG", () => {
  const png = pngPrueba();
  it("acepta un PNG real (bytes y data URL)", () => {
    assert.equal(validarFirmaPng(png).mime, "image/png");
    const v = validarFirmaPng(`data:image/png;base64,${png.toString("base64")}`);
    assert.equal(v.tamano, png.length);
  });
  it("rechaza JPEG, basura, truncado, dimensiones absurdas y tamaño excesivo", () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(80).fill(0)]);
    assert.throws(() => validarFirmaPng(jpg), /PNG/);
    assert.throws(() => validarFirmaPng("data:image/jpeg;base64,AAAA"), /PNG/);
    assert.throws(() => validarFirmaPng(png.subarray(0, png.length - 12)), /incompleta|dañada/);
    assert.throws(() => validarFirmaPng(pngPrueba(10, 10)), /tamaño de imagen/);
    assert.throws(() => validarFirmaPng(new Uint8Array(10)), /Falta la firma/);
    const grande = Buffer.concat([png.subarray(0, 33), Buffer.alloc(400 * 1024), png.subarray(png.length - 12)]);
    assert.throws(() => validarFirmaPng(grande), /demasiado grande/);
  });
  it("foto de apoyo: imagen sí, PDF no", () => {
    assert.equal(exigirImagen(validarBytes(png, "placa.png")).mime, "image/png");
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", "latin1");
    assert.throws(() => exigirImagen(validarBytes(pdf, "x.pdf")), ErrorCajaMenor);
  });
});

describe("relación de legalización", () => {
  it("RL-AAAA-NNN", () => {
    assert.equal(formatoRelacion(2026, 1), "RL-2026-001");
    assert.equal(formatoRelacion(2026, 1234), "RL-2026-1234");
  });
  it("periodo válido", () => {
    assert.throws(() => parsear(relacionSchema, { desde: "2026-12-10", hasta: "2026-12-01", soporteIds: [1] }), /posterior/);
  });
  const s = (id: number, o: Partial<{ estado: "EN_REVISION" | "APROBADO" | "RECHAZADO"; relacionId: number | null; fechaGasto: string; valor: number }> = {}) =>
    ({ id, estado: "APROBADO" as const, relacionId: null, fechaGasto: "2026-12-05", valor: 1000, ...o });
  it("solo aprobados, sin relación, dentro del periodo, sin repetidos", () => {
    assert.deepEqual(validarSoportesRelacion([1, 2], [s(1), s(2, { valor: 2500 })], "2026-12-01", "2026-12-07"), { total: 3500 });
    assert.throws(() => validarSoportesRelacion([1, 1], [s(1)], "2026-12-01", "2026-12-07"), /dos veces/);
    assert.throws(() => validarSoportesRelacion([9], [s(1)], "2026-12-01", "2026-12-07"), /no existe/);
    assert.throws(() => validarSoportesRelacion([1], [s(1, { estado: "EN_REVISION" })], "2026-12-01", "2026-12-07"), /no está aprobado/);
    assert.throws(() => validarSoportesRelacion([1], [s(1, { relacionId: 4 })], "2026-12-01", "2026-12-07"), /otra relación/);
    assert.throws(() => validarSoportesRelacion([1], [s(1, { fechaGasto: "2026-12-08" })], "2026-12-01", "2026-12-07"), /fuera del periodo/);
  });
  it("soporte en relación bloqueado", () => {
    validarFueraDeRelacion(null);
    assert.throws(() => validarFueraDeRelacion({ consecutivo: "RL-2026-001" }), /RL-2026-001/);
  });
});

describe("avisos: vencimiento (plazo 5)", () => {
  const PLAZO = 5;
  // Transferencia del 1-dic: al día hasta el 5-dic, vencida desde el 6-dic.
  function tr(hoy: string, o: { valor?: number; aplicado?: number; estadoAp?: "EN_REVISION" | "APROBADO" } = {}): TransferenciaParaAviso {
    const fecha = "2026-12-01";
    const mov = { fecha, valor: o.valor ?? 50_000, aplicaciones: o.aplicado ? [{ valor: o.aplicado, estado: o.estadoAp ?? "EN_REVISION" }] : [], reintegros: [] };
    const e = estadoTransferencia(mov, hoy, PLAZO);
    return {
      id: 7, consecutivo: "CM-2026-0007", titularId: 3, titular: "Karina Rueda", fecha, valor: mov.valor, concepto: "Anticipo",
      estado: e.estado, fechaVencimiento: e.fechaVencimiento, saldoComprometido: e.saldos.comprometido,
    };
  }
  const tipos = (hoy: string, o = {}) => avisosDeVencimiento([tr(hoy, o)], hoy).map((u) => `${u.tipo}:${u.clave}`);

  it("por vencer 2 días antes (4-dic) y 1 día antes (5-dic) con la MISMA clave", () => {
    assert.deepEqual(tipos("2026-12-02"), []);
    assert.deepEqual(tipos("2026-12-03"), []);
    assert.deepEqual(tipos("2026-12-04"), ["POR_VENCER:POR_VENCER:T7:2026-12-06"]);
    assert.deepEqual(tipos("2026-12-05"), ["POR_VENCER:POR_VENCER:T7:2026-12-06"]);
  });
  it("vencida desde el 6-dic, clave fija (no se repite cada día)", () => {
    assert.deepEqual(tipos("2026-12-06"), ["VENCIDA:VENCIDA:T7:2026-12-06"]);
    assert.deepEqual(tipos("2026-12-08"), ["VENCIDA:VENCIDA:T7:2026-12-06"]);
  });
  it("vencida: solo dentro de la ventana de 3 días (evita ráfaga en el primer arranque)", () => {
    assert.equal(VENTANA_DIAS_VENCIDA, 3);
    assert.deepEqual(tipos("2026-12-09"), ["VENCIDA:VENCIDA:T7:2026-12-06"]); // día 3: último
    assert.deepEqual(tipos("2026-12-10"), []); // día 4: ya no
    assert.deepEqual(tipos("2026-12-20"), []); // lo cubre el corte semanal
  });
  it("cubierta (en revisión o legalizada) no avisa; parcial sí", () => {
    assert.deepEqual(tipos("2026-12-04", { aplicado: 50_000 }), []);
    assert.deepEqual(tipos("2026-12-08", { aplicado: 50_000, estadoAp: "APROBADO" }), []);
    assert.equal(tipos("2026-12-04", { aplicado: 10_000 }).length, 1);
    const u = avisosDeVencimiento([tr("2026-12-04", { aplicado: 10_000 })], "2026-12-04")[0]!;
    assert.equal((u.datos as { saldoPorLegalizar: number }).saldoPorLegalizar, 40_000);
    assert.equal(u.grupo, "POR_VENCER:titular:3");
  });
});

describe("avisos: corte semanal, destinatarios, claves y agrupación", () => {
  it("días de la semana (Bogotá, fechas de calendario)", () => {
    assert.equal(diaSemana("2026-12-14"), 1); // lunes
    assert.equal(lunesDeSemana("2026-12-14"), "2026-12-14");
    assert.equal(lunesDeSemana("2026-12-16"), "2026-12-14");
    assert.equal(lunesDeSemana("2026-12-20"), "2026-12-14"); // domingo
    assert.equal(esDiaDeCorte("2026-12-14"), true);
    assert.equal(esDiaDeCorte("2026-12-15"), true); // martes: recuperación
    assert.equal(esDiaDeCorte("2026-12-16"), false);
  });
  const fila = (titular: string, saldo: number, dias: number | null): FilaCorteSemanal => ({
    titularId: titular.length, titular, saldoPendiente: saldo, saldoPorLegalizar: saldo, nVencidas: 0, valorVencido: 0,
    masAntigua: dias == null ? null : { consecutivo: "CM", fecha: sumarDias("2026-12-14", -dias), dias },
  });
  it("corte: lunes y martes con la misma clave; ordenado por antigüedad; sin saldo fuera", () => {
    const filas = [fila("Ana", 10_000, 3), fila("Beto", 50_000, 20), fila("Ceci", 0, null)];
    const lunes = avisoCorteSemanal(filas, "2026-12-14")!;
    const martes = avisoCorteSemanal(filas, "2026-12-15")!;
    assert.equal(lunes.clave, "CORTE_SEMANAL:semana:2026-12-14");
    assert.equal(martes.clave, lunes.clave);
    assert.equal(avisoCorteSemanal(filas, "2026-12-16"), null);
    const d = lunes.datos as { filas: FilaCorteSemanal[]; totalPendiente: number };
    assert.deepEqual(d.filas.map((f) => f.titular), ["Beto", "Ana"]);
    assert.equal(d.totalPendiente, 60_000);
  });
  it("destinatarios por tipo; colaborador sin usuario se omite y queda anotado", () => {
    const c = { contabilidad: ["conta@x.co", "Admin@x.co"], gerencia: ["gere@x.co", "admin@x.co"] };
    assert.deepEqual(resolverDestinatarios("NUEVA_TRANSFERENCIA", { ...c, colaborador: "kari@x.co" }), { para: ["kari@x.co"], cc: [], omitidos: [] });
    assert.deepEqual(resolverDestinatarios("VENCIDA", { ...c, colaborador: "kari@x.co" }).cc, ["conta@x.co", "admin@x.co"]);
    const sinUsuario = resolverDestinatarios("VENCIDA", { ...c, colaborador: null });
    assert.deepEqual(sinUsuario.para, ["conta@x.co", "admin@x.co"]); // la copia pasa a "para"
    assert.equal(sinUsuario.omitidos.length, 1);
    const rech = resolverDestinatarios("SOPORTE_RECHAZADO", { ...c, colaborador: null });
    assert.deepEqual(rech.para, []);
    assert.deepEqual(resolverDestinatarios("SOBRE_TOPE", { ...c, colaborador: "kari@x.co" }).para, ["gere@x.co", "admin@x.co"]);
    assert.deepEqual(resolverDestinatarios("CORTE_SEMANAL", { ...c, colaborador: null }).para, ["conta@x.co", "admin@x.co", "gere@x.co"]);
  });
  it("clave = tipo:referencia:fecha; agrupación por grupo", () => {
    assert.equal(claveAviso("POR_VENCER", "T1", "2026-12-06"), "POR_VENCER:T1:2026-12-06");
    const u = avisoNuevaTransferencia({
      transferenciaId: 9, consecutivo: "CM-2026-0009", titularId: 3, titular: "K", fecha: "2026-12-11", valor: 1, concepto: "c",
      fechaVencimiento: "2026-12-16", saldoPorLegalizar: 1, diasParaVencer: 5,
    }, "2026-12-11");
    assert.equal(u.clave, "NUEVA_TRANSFERENCIA:T9:2026-12-11");
    const f = (id: number, grupo: string): FilaAvisoReservada => ({ id, clave: `c${id}`, tipo: "POR_VENCER", referencia: "", fecha: "2026-12-06", grupo, titularId: 1, datos: u.datos });
    const lotes = agruparAvisos([f(3, "A"), f(1, "A"), f(2, "B")]);
    assert.deepEqual(lotes.map((l) => [l.grupo, l.ids]), [["A", [1, 3]], ["B", [2]]]);
  });
});

describe("relación: límites del PDF", () => {
  it("máximo 150 soportes por relación", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    assert.equal(MAX_SOPORTES_RELACION, 150);
    assert.doesNotThrow(() => parsear(relacionSchema, { desde: "2026-12-01", hasta: "2026-12-10", soporteIds: ids(150) }));
    assert.throws(() => parsear(relacionSchema, { desde: "2026-12-01", hasta: "2026-12-10", soporteIds: ids(151) }), /máximo 150/);
  });
  it("adjuntos por encima de 120 MB: error claro que sugiere partir la relación", () => {
    assert.doesNotThrow(() => validarTamanoPdfRelacion(MAX_BYTES_ADJUNTOS_PDF_RELACION));
    assert.throws(() => validarTamanoPdfRelacion(MAX_BYTES_ADJUNTOS_PDF_RELACION + 1), (e: unknown) => e instanceof ErrorRelacionGrande && /120 MB/.test(e.message) && /partida/.test(e.message));
  });
});

describe("avisos: SOBRE_TOPE versionado y reintentos", () => {
  const datos = (version?: number): DatosSoporteAviso => ({
    soporteId: 5, titularId: 1, titular: "K", tipoSoporte: "Factura", valor: 1, fechaGasto: "2026-12-10", tercero: "T", rubro: "R",
    justificacion: null, transferencias: [], tieneArchivo: false, ...(version !== undefined ? { version } : {}),
  });
  it("una edición el mismo día (otra versión) genera otra clave", () => {
    const a = avisoSobreTope(datos(1000), "2026-12-11");
    const b = avisoSobreTope(datos(2000), "2026-12-11");
    assert.equal(a.clave, "SOBRE_TOPE:S5:2026-12-11:V1000");
    assert.notEqual(a.clave, b.clave);
    assert.equal(a.clave, avisoSobreTope(datos(1000), "2026-12-11").clave); // misma versión: idempotente
  });
  const ahora = new Date("2026-12-11T15:00:00Z");
  const hace = (min: number) => new Date(ahora.getTime() - min * 60_000);
  it("ENVIANDO atascado con intentos agotados pasa a ERROR definitivo", () => {
    assert.equal(decidirReintentoAviso({ estado: "ENVIANDO", intentos: 3, reservadoEn: hace(31), procesadoEn: null }, ahora), "ERROR_DEFINITIVO");
    assert.equal(decidirReintentoAviso({ estado: "ENVIANDO", intentos: 2, reservadoEn: hace(31), procesadoEn: null }, ahora), "ENVIAR");
    assert.equal(decidirReintentoAviso({ estado: "ENVIANDO", intentos: 3, reservadoEn: hace(10), procesadoEn: null }, ahora), "ESPERAR");
  });
  it("ERROR con intentos pendientes solo se reintenta pasada 1 hora; agotado no se reintenta", () => {
    assert.equal(decidirReintentoAviso({ estado: "ERROR", intentos: 1, reservadoEn: null, procesadoEn: hace(30) }, ahora), "ESPERAR");
    assert.equal(decidirReintentoAviso({ estado: "ERROR", intentos: 1, reservadoEn: null, procesadoEn: hace(61) }, ahora), "ENVIAR");
    assert.equal(decidirReintentoAviso({ estado: "ERROR", intentos: 3, reservadoEn: null, procesadoEn: hace(600) }, ahora), "NADA");
    assert.equal(decidirReintentoAviso({ estado: "PENDIENTE", intentos: 0, reservadoEn: null, procesadoEn: null }, ahora), "ENVIAR");
    assert.equal(decidirReintentoAviso({ estado: "ENVIADO", intentos: 1, reservadoEn: null, procesadoEn: hace(1) }, ahora), "NADA");
  });
});
