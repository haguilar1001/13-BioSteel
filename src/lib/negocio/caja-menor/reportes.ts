// ==========================================================
// Caja menor Bink — reportes (fase 2): arqueo, conciliación del mes, gasto por
// rubro y antigüedad de saldos. Solo lectura; requiere cajamenor.ver.
//
// Dos capas:
// - Funciones PURAS (sin Prisma) que reciben filas ya leídas: se prueban con
//   `node --test` (reportes.test.ts).
// - Consultas de servidor (`reporteArqueo`, `reporteConciliacion`,
//   `reporteGastoRubro`, `reporteAntiguedad`) que leen la base y llaman a las puras.
//
// Fechas "AAAA-MM-DD" = día de Colombia; pesos enteros.
//
// Saldo "a una fecha" (arqueo y antigüedad): por cada transferencia con fecha ≤ corte,
//   saldo = valor − soportes APROBADOS con fecha del gasto ≤ corte − reintegros con fecha ≤ corte.
// Es el saldo CONTABLE de saldos.ts. El tablero con `hasta` usa esta misma función
// (`saldoACorte`), así que tablero y arqueo dan el mismo saldo por colaborador.
// ==========================================================
import "server-only";
import type { UsuarioConRol } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import type { HojaExport } from "@/lib/xlsx-export";
import { cargarTransferencias, exigir, type TransferenciaVista, type Tx } from "./acceso";
import type { DetalleRelacion } from "./relaciones";
import { ErrorCajaMenor } from "./reglas";
import { ETIQUETA_ESTADO, diasEntre, esFechaValida, fechaDb, fechaIso, hoyBogota } from "./saldos";

// ---------------- Fechas ----------------

const MESES = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

/** "AAAA-MM" válido (año 2000–2100). */
export function esMesValido(s: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(s);
  if (!m) return false;
  const a = Number(m[1]);
  const mm = Number(m[2]);
  return a >= 2000 && a <= 2100 && mm >= 1 && mm <= 12;
}

/** "2026-02" → { desde: "2026-02-01", hasta: "2026-02-28" }. */
export function rangoMes(mes: string): { desde: string; hasta: string } {
  if (!esMesValido(mes)) throw new ErrorCajaMenor("Mes inválido (use AAAA-MM).");
  const [a, m] = mes.split("-").map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

/** "2026-12" → "Diciembre 2026". */
export function etiquetaMes(mes: string): string {
  const [a, m] = mes.split("-");
  return `${MESES[Number(m)] ?? m} ${a}`;
}

function exigirFecha(f: string, campo: string): void {
  if (!esFechaValida(f)) throw new ErrorCajaMenor(`${campo}: fecha inválida.`);
}

// ---------------- Arqueo (saldo a una fecha) ----------------

export interface TransferenciaParaCorte {
  id: number;
  consecutivo: string;
  titularId: number;
  fecha: string;
  valor: number;
  aplicaciones: { valor: number; estado: string; fechaGasto: string }[];
  reintegros: { valor: number; fecha: string }[];
}

export interface SaldoACorte {
  aprobado: number;
  reintegrado: number;
  saldo: number;
}

/** Saldo contable de una transferencia al cierre del día `corte` (ver cabecera). */
export function saldoACorte(t: TransferenciaParaCorte, corte: string): SaldoACorte {
  let aprobado = 0;
  for (const a of t.aplicaciones) if (a.estado === "APROBADO" && a.fechaGasto <= corte) aprobado += a.valor;
  let reintegrado = 0;
  for (const r of t.reintegros) if (r.fecha <= corte) reintegrado += r.valor;
  return { aprobado, reintegrado, saldo: t.valor - aprobado - reintegrado };
}

export interface FilaArqueo {
  titularId: number;
  nombre: string;
  esTarjetaMadre: boolean;
  nTransferencias: number;
  transferido: number;
  legalizado: number;
  reintegrado: number;
  saldo: number;
}

export interface Arqueo {
  corte: string;
  filas: FilaArqueo[];
  totales: { transferido: number; legalizado: number; reintegrado: number; /** total por legalizar = suma de saldos */ saldo: number };
  /** Saldo del sistema de los titulares marcados como tarjeta madre. */
  saldoTarjetaMadreSistema: number;
  /** Saldo digitado de la tarjeta madre (no está en el sistema); null si no se digitó. */
  saldoTarjetaMadreDigitado: number | null;
  /** digitado − sistema (null si no se digitó). */
  diferencia: number | null;
}

export function calcularArqueo(
  ts: TransferenciaParaCorte[],
  titulares: { id: number; nombre: string; esTarjetaMadre: boolean }[],
  corte: string,
  saldoTarjetaMadreDigitado: number | null = null,
): Arqueo {
  const porTitular = new Map<number, FilaArqueo>();
  for (const t of titulares) {
    porTitular.set(t.id, { titularId: t.id, nombre: t.nombre, esTarjetaMadre: t.esTarjetaMadre, nTransferencias: 0, transferido: 0, legalizado: 0, reintegrado: 0, saldo: 0 });
  }
  for (const t of ts) {
    if (t.fecha > corte) continue;
    const f = porTitular.get(t.titularId);
    if (!f) continue;
    const s = saldoACorte(t, corte);
    f.nTransferencias++;
    f.transferido += t.valor;
    f.legalizado += s.aprobado;
    f.reintegrado += s.reintegrado;
    f.saldo += s.saldo;
  }
  const filas = [...porTitular.values()]
    .filter((f) => f.nTransferencias > 0)
    .sort((a, b) => b.saldo - a.saldo || a.nombre.localeCompare(b.nombre, "es"));
  const totales = { transferido: 0, legalizado: 0, reintegrado: 0, saldo: 0 };
  for (const f of filas) {
    totales.transferido += f.transferido;
    totales.legalizado += f.legalizado;
    totales.reintegrado += f.reintegrado;
    totales.saldo += f.saldo;
  }
  const saldoTarjetaMadreSistema = filas.filter((f) => f.esTarjetaMadre).reduce((s, f) => s + f.saldo, 0);
  return {
    corte, filas, totales, saldoTarjetaMadreSistema, saldoTarjetaMadreDigitado,
    diferencia: saldoTarjetaMadreDigitado == null ? null : saldoTarjetaMadreDigitado - saldoTarjetaMadreSistema,
  };
}

/** Transferencias con lo necesario para `saldoACorte`. `ids` limita a esas transferencias (lo usa el tablero con `hasta`). */
export async function transferenciasParaCorte(
  corte: string, titularId?: number, ids?: number[], db: Tx | typeof prisma = prisma,
): Promise<TransferenciaParaCorte[]> {
  const filas = await db.transferenciaCajaMenor.findMany({
    where: { fecha: { lte: fechaDb(corte) }, ...(titularId ? { titularId } : {}), ...(ids ? { id: { in: ids } } : {}) },
    select: {
      id: true, consecutivo: true, titularId: true, fecha: true, valor: true,
      aplicaciones: { select: { valor: true, soporte: { select: { estado: true, fechaGasto: true } } } },
      reintegros: { select: { valor: true, fecha: true } },
    },
    orderBy: [{ fecha: "asc" }, { id: "asc" }],
  });
  return filas.map((f) => ({
    id: f.id, consecutivo: f.consecutivo, titularId: f.titularId, fecha: fechaIso(f.fecha), valor: f.valor,
    aplicaciones: f.aplicaciones.map((a) => ({ valor: a.valor, estado: a.soporte.estado, fechaGasto: fechaIso(a.soporte.fechaGasto) })),
    reintegros: f.reintegros.map((r) => ({ valor: r.valor, fecha: fechaIso(r.fecha) })),
  }));
}

/** Arqueo a una fecha (por omisión hoy). `saldoTarjetaMadre` opcional, en pesos. Requiere cajamenor.ver. */
export async function reporteArqueo(usuario: UsuarioConRol, p: { corte?: string; saldoTarjetaMadre?: number | null } = {}): Promise<Arqueo> {
  await exigir(usuario, "cajamenor.ver");
  const corte = p.corte || hoyBogota();
  exigirFecha(corte, "Fecha de corte");
  const [ts, titulares] = await Promise.all([
    transferenciasParaCorte(corte),
    prisma.titularCajaMenor.findMany({ select: { id: true, nombre: true, esTarjetaMadre: true } }),
  ]);
  return calcularArqueo(ts, titulares, corte, p.saldoTarjetaMadre ?? null);
}

// ---------------- Antigüedad de saldos ----------------

export const RANGOS_ANTIGUEDAD = ["0–8 días", "9–15 días", "16–30 días", "Más de 30 días"] as const;

/** Índice del rango (0..3) según los días desde la transferencia hasta el corte. */
export function rangoAntiguedad(dias: number): 0 | 1 | 2 | 3 {
  if (dias <= 8) return 0;
  if (dias <= 15) return 1;
  if (dias <= 30) return 2;
  return 3;
}

export interface FilaAntiguedad {
  titularId: number;
  nombre: string;
  /** Saldo pendiente por rango (mismo orden que RANGOS_ANTIGUEDAD). */
  rangos: [number, number, number, number];
  total: number;
  /** Días de la transferencia más antigua con saldo. */
  maxDias: number;
}

export interface Antiguedad {
  corte: string;
  filas: FilaAntiguedad[];
  totales: { rangos: [number, number, number, number]; total: number };
}

/** Saldo contable a la fecha de cada transferencia con saldo > 0, repartido por días de antigüedad. */
export function calcularAntiguedad(
  ts: TransferenciaParaCorte[],
  titulares: { id: number; nombre: string }[],
  corte: string,
): Antiguedad {
  const nombre = new Map(titulares.map((t) => [t.id, t.nombre]));
  const porTitular = new Map<number, FilaAntiguedad>();
  for (const t of ts) {
    if (t.fecha > corte) continue;
    const { saldo } = saldoACorte(t, corte);
    if (saldo <= 0) continue;
    const dias = diasEntre(t.fecha, corte);
    const f = porTitular.get(t.titularId) ?? { titularId: t.titularId, nombre: nombre.get(t.titularId) ?? `#${t.titularId}`, rangos: [0, 0, 0, 0] as [number, number, number, number], total: 0, maxDias: 0 };
    f.rangos[rangoAntiguedad(dias)] += saldo;
    f.total += saldo;
    f.maxDias = Math.max(f.maxDias, dias);
    porTitular.set(t.titularId, f);
  }
  const filas = [...porTitular.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, "es"));
  const totales = { rangos: [0, 0, 0, 0] as [number, number, number, number], total: 0 };
  for (const f of filas) {
    f.rangos.forEach((v, i) => { totales.rangos[i] = (totales.rangos[i] ?? 0) + v; });
    totales.total += f.total;
  }
  return { corte, filas, totales };
}

/** Antigüedad de saldos pendientes a una fecha (por omisión hoy). Requiere cajamenor.ver. */
export async function reporteAntiguedad(usuario: UsuarioConRol, p: { corte?: string } = {}): Promise<Antiguedad> {
  await exigir(usuario, "cajamenor.ver");
  const corte = p.corte || hoyBogota();
  exigirFecha(corte, "Fecha de corte");
  const [ts, titulares] = await Promise.all([
    transferenciasParaCorte(corte),
    prisma.titularCajaMenor.findMany({ select: { id: true, nombre: true } }),
  ]);
  return calcularAntiguedad(ts, titulares, corte);
}

// ---------------- Gasto por rubro ----------------

export type Agrupacion = "mes" | "anio";

export interface SoporteParaGasto {
  fechaGasto: string;
  valor: number;
  rubro: string;
  cuentaSiesa: string;
}

export interface FilaGastoRubro {
  rubro: string;
  cuentaSiesa: string;
  porPeriodo: Record<string, number>;
  total: number;
  nSoportes: number;
}

export interface GastoRubro {
  desde: string;
  hasta: string;
  agrupar: Agrupacion;
  periodos: string[];
  filas: FilaGastoRubro[];
  totalPorPeriodo: Record<string, number>;
  total: number;
  nSoportes: number;
}

/** "2026-12-05" → "2026-12" (mes) o "2026" (año). */
export function periodoDe(fecha: string, agrupar: Agrupacion): string {
  return agrupar === "mes" ? fecha.slice(0, 7) : fecha.slice(0, 4);
}

/** Totales por rubro y periodo de soportes ya filtrados (aprobados). Rubros por cuenta Siesa y nombre. */
export function agruparGastoPorRubro(soportes: SoporteParaGasto[], agrupar: Agrupacion, desde: string, hasta: string): GastoRubro {
  const periodos = new Set<string>();
  const m = new Map<string, FilaGastoRubro>();
  const totalPorPeriodo: Record<string, number> = {};
  let total = 0;
  for (const s of soportes) {
    const p = periodoDe(s.fechaGasto, agrupar);
    periodos.add(p);
    const k = `${s.cuentaSiesa}|${s.rubro}`;
    const f = m.get(k) ?? { rubro: s.rubro, cuentaSiesa: s.cuentaSiesa, porPeriodo: {}, total: 0, nSoportes: 0 };
    f.porPeriodo[p] = (f.porPeriodo[p] ?? 0) + s.valor;
    f.total += s.valor;
    f.nSoportes++;
    m.set(k, f);
    totalPorPeriodo[p] = (totalPorPeriodo[p] ?? 0) + s.valor;
    total += s.valor;
  }
  const filas = [...m.values()].sort((a, b) => b.total - a.total || a.rubro.localeCompare(b.rubro, "es"));
  return { desde, hasta, agrupar, periodos: [...periodos].sort(), filas, totalPorPeriodo, total, nSoportes: soportes.length };
}

export interface FiltrosGastoRubro {
  desde?: string;
  hasta?: string;
  agrupar?: Agrupacion;
  titularId?: number;
  /** Solo los gastos imputados a este fondo fijo. */
  fondoId?: number;
}

/** Gasto aprobado por rubro (por fecha del gasto). Por omisión: del 1-ene del año actual a hoy, por mes. Requiere cajamenor.ver. */
export async function reporteGastoRubro(usuario: UsuarioConRol, f: FiltrosGastoRubro = {}): Promise<GastoRubro> {
  await exigir(usuario, "cajamenor.ver");
  const hoy = hoyBogota();
  const desde = f.desde || `${hoy.slice(0, 4)}-01-01`;
  const hasta = f.hasta || hoy;
  exigirFecha(desde, "Desde");
  exigirFecha(hasta, "Hasta");
  if (desde > hasta) throw new ErrorCajaMenor("La fecha inicial no puede ser posterior a la final.");
  const agrupar: Agrupacion = f.agrupar === "anio" ? "anio" : "mes";
  const filas = await prisma.soporteCajaMenor.findMany({
    where: {
      estado: "APROBADO",
      fechaGasto: { gte: fechaDb(desde), lte: fechaDb(hasta) },
      ...(f.titularId ? { titularId: f.titularId } : {}),
      ...(f.fondoId ? { fondoId: f.fondoId } : {}),
    },
    select: { fechaGasto: true, valor: true, rubro: { select: { nombre: true, cuentaSiesa: true } } },
  });
  return agruparGastoPorRubro(
    filas.map((s) => ({ fechaGasto: fechaIso(s.fechaGasto), valor: s.valor, rubro: s.rubro.nombre, cuentaSiesa: s.rubro.cuentaSiesa })),
    agrupar, desde, hasta,
  );
}

/** Encabezado legible del periodo ("Dic 2026" o "2026"). */
export function etiquetaPeriodo(p: string): string {
  return p.length === 7 ? etiquetaMes(p) : p;
}

// ---------------- Conciliación del mes ----------------

export type TipoMovimiento = "Transferencia" | "Saldo inicial" | "Reintegro";

export interface MovimientoConciliacion {
  fecha: string;
  tipo: TipoMovimiento;
  consecutivo: string;
  titular: string;
  referencia: string;
  valor: number;
  legalizado: number;
  reintegrado: number;
  saldo: number;
  estado: string;
  conciliacion: "Conciliado" | "Sin conciliar" | "No aplica";
}

export interface Conciliacion {
  mes: string;
  desde: string;
  hasta: string;
  movimientos: MovimientoConciliacion[];
  resumen: { transferido: number; reintegrado: number; nSinConciliar: number; valorSinConciliar: number; nMovimientos: number };
}

export interface ReintegroParaConciliar {
  fecha: string;
  valor: number;
  referencia: string | null;
  conciliado: boolean;
  titular: string;
  transferencia: string;
}

/**
 * Une transferencias (con su estado ya calculado) y reintegros del mes.
 * - Transferencia de EXTRACTO: Conciliado. MANUAL: Sin conciliar (no hay cargue de extracto aún).
 *   SALDO_INICIAL: No aplica (es un saldo de arranque, no un movimiento de la tarjeta).
 * - Reintegro: Conciliado / Sin conciliar según su marca.
 */
export function movimientosConciliacion(
  ts: (TransferenciaVista & { titular: string })[],
  reintegros: ReintegroParaConciliar[],
): MovimientoConciliacion[] {
  const filas: MovimientoConciliacion[] = [];
  for (const t of ts) {
    const inicial = t.origen === "SALDO_INICIAL";
    filas.push({
      fecha: t.fecha, tipo: inicial ? "Saldo inicial" : "Transferencia", consecutivo: t.consecutivo, titular: t.titular,
      referencia: t.refBink ?? "", valor: t.valor, legalizado: t.saldos.aprobado, reintegrado: t.saldos.reintegrado, saldo: t.saldos.contable,
      estado: ETIQUETA_ESTADO[t.estado],
      conciliacion: inicial ? "No aplica" : t.origen === "EXTRACTO" ? "Conciliado" : "Sin conciliar",
    });
  }
  for (const r of reintegros) {
    filas.push({
      fecha: r.fecha, tipo: "Reintegro", consecutivo: r.transferencia, titular: r.titular,
      referencia: r.referencia ?? "", valor: r.valor, legalizado: 0, reintegrado: r.valor, saldo: 0,
      estado: "Reintegrado", conciliacion: r.conciliado ? "Conciliado" : "Sin conciliar",
    });
  }
  return filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.tipo.localeCompare(b.tipo) || a.consecutivo.localeCompare(b.consecutivo));
}

export function resumirConciliacion(m: MovimientoConciliacion[]): Conciliacion["resumen"] {
  const r = { transferido: 0, reintegrado: 0, nSinConciliar: 0, valorSinConciliar: 0, nMovimientos: m.length };
  for (const x of m) {
    if (x.tipo === "Transferencia") r.transferido += x.valor;
    if (x.tipo === "Reintegro") r.reintegrado += x.valor;
    if (x.conciliacion === "Sin conciliar") { r.nSinConciliar++; r.valorSinConciliar += x.valor; }
  }
  return r;
}

/** Movimientos registrados en el mes "AAAA-MM" (por omisión el actual) con su estado. Requiere cajamenor.ver. */
export async function reporteConciliacion(usuario: UsuarioConRol, p: { mes?: string } = {}): Promise<Conciliacion> {
  await exigir(usuario, "cajamenor.ver");
  const mes = p.mes || hoyBogota().slice(0, 7);
  const { desde, hasta } = rangoMes(mes);
  const rango = { gte: fechaDb(desde), lte: fechaDb(hasta) };
  const [ts, titulares, reintegros] = await Promise.all([
    cargarTransferencias({ fecha: rango }),
    prisma.titularCajaMenor.findMany({ select: { id: true, nombre: true } }),
    prisma.reintegroCajaMenor.findMany({
      where: { fecha: rango },
      select: { fecha: true, valor: true, referencia: true, conciliado: true, titular: { select: { nombre: true } }, transferencia: { select: { consecutivo: true } } },
    }),
  ]);
  const nombre = new Map(titulares.map((t) => [t.id, t.nombre]));
  const movimientos = movimientosConciliacion(
    ts.map((t) => ({ ...t, titular: nombre.get(t.titularId) ?? `#${t.titularId}` })),
    reintegros.map((r) => ({ fecha: fechaIso(r.fecha), valor: r.valor, referencia: r.referencia, conciliado: r.conciliado, titular: r.titular.nombre, transferencia: r.transferencia.consecutivo })),
  );
  return { mes, desde, hasta, movimientos, resumen: resumirConciliacion(movimientos) };
}

// ---------------- Hojas de Excel ----------------

const dmy = (s: string): string => s.split("-").reverse().join("/");

export function hojasArqueo(a: Arqueo): HojaExport[] {
  const filas: (string | number)[][] = a.filas.map((f) => [f.nombre, f.nTransferencias, f.transferido, f.legalizado, f.reintegrado, f.saldo]);
  filas.push(["TOTAL POR LEGALIZAR", a.filas.reduce((s, f) => s + f.nTransferencias, 0), a.totales.transferido, a.totales.legalizado, a.totales.reintegrado, a.totales.saldo]);
  const resumen: (string | number)[][] = [
    ["Fecha de corte", dmy(a.corte)],
    ["Total por legalizar (saldo contable)", a.totales.saldo],
    ["Saldo tarjeta madre según el sistema", a.saldoTarjetaMadreSistema],
  ];
  if (a.saldoTarjetaMadreDigitado != null && a.diferencia != null) {
    resumen.push(["Saldo tarjeta madre digitado", a.saldoTarjetaMadreDigitado], ["Diferencia (digitado − sistema)", a.diferencia]);
  }
  return [
    { nombre: "Arqueo", encabezado: ["Colaborador", "Transferencias", "Transferido", "Legalizado", "Reintegrado", "Saldo pendiente"], filas, anchos: [30, 15, 16, 16, 16, 18] },
    { nombre: "Resumen", encabezado: ["Concepto", "Valor"], filas: resumen, anchos: [42, 18] },
  ];
}

export function hojasAntiguedad(a: Antiguedad): HojaExport[] {
  const filas: (string | number)[][] = a.filas.map((f) => [f.nombre, ...f.rangos, f.total, f.maxDias]);
  filas.push(["TOTAL", ...a.totales.rangos, a.totales.total, ""]);
  return [{ nombre: `Antigüedad ${dmy(a.corte).replaceAll("/", "-")}`, encabezado: ["Colaborador", ...RANGOS_ANTIGUEDAD, "Total", "Días de la más antigua"], filas, anchos: [30, 15, 15, 15, 17, 16, 22] }];
}

export function hojasConciliacion(c: Conciliacion): HojaExport[] {
  const filas: (string | number)[][] = c.movimientos.map((m) => [dmy(m.fecha), m.tipo, m.consecutivo, m.titular, m.referencia, m.valor, m.legalizado, m.reintegrado, m.saldo, m.estado, m.conciliacion]);
  const r = c.resumen;
  return [
    { nombre: "Movimientos", encabezado: ["Fecha", "Tipo", "Consecutivo", "Colaborador", "Referencia", "Valor", "Legalizado", "Reintegrado", "Saldo", "Estado", "Conciliación"], filas, anchos: [12, 14, 16, 28, 18, 14, 14, 14, 14, 14, 15] },
    {
      nombre: "Resumen",
      encabezado: ["Concepto", "Valor"],
      filas: [["Mes", etiquetaMes(c.mes)], ["Transferido en el mes", r.transferido], ["Reintegrado en el mes", r.reintegrado], ["Movimientos sin conciliar", r.nSinConciliar], ["Valor sin conciliar", r.valorSinConciliar]],
      anchos: [30, 18],
    },
  ];
}

export function hojasGastoRubro(g: GastoRubro): HojaExport[] {
  const cuerpo: (string | number)[][] = g.filas.map((f) => [f.rubro, f.cuentaSiesa, ...g.periodos.map((p) => f.porPeriodo[p] ?? 0), f.total, f.nSoportes]);
  cuerpo.push(["TOTAL", "", ...g.periodos.map((p) => g.totalPorPeriodo[p] ?? 0), g.total, g.nSoportes]);
  return [{
    nombre: "Gasto por rubro",
    encabezado: ["Rubro", "Cuenta Siesa", ...g.periodos.map(etiquetaPeriodo), "Total", "Soportes"],
    filas: cuerpo,
    anchos: [30, 14, ...g.periodos.map(() => 16), 16, 10],
  }];
}

/** Detalle de una relación de legalización: datos, soportes y totales por rubro (cuenta Siesa). */
export function hojasRelacion(d: DetalleRelacion): HojaExport[] {
  const r = d.relacion;
  const soportes: (string | number)[][] = d.soportes.map((s) => [
    dmy(s.fechaGasto), s.titular.nombre, s.rubro.nombre, s.rubro.cuentaSiesa, s.tipoEtiqueta, s.tercero, s.terceroDoc, s.numero ?? "", s.detalle, s.valor,
  ]);
  soportes.push(["TOTAL", "", "", "", "", "", "", "", "", d.soportes.reduce((s, x) => s + x.valor, 0)]);
  const rubros: (string | number)[][] = d.porRubro.map((x) => [x.cuentaSiesa, x.rubro, x.nSoportes, x.valor]);
  rubros.push(["TOTAL", "", d.porRubro.reduce((s, x) => s + x.nSoportes, 0), d.porRubro.reduce((s, x) => s + x.valor, 0)]);
  const datos: (string | number)[][] = [
    ["Consecutivo", r.consecutivo], ["Estado", r.estado === "VIGENTE" ? "Vigente" : "Anulada"],
    ["Periodo (fecha del gasto)", `${dmy(r.desde)} a ${dmy(r.hasta)}`], ["Total", r.total], ["Soportes", r.nSoportes],
    ["Creada por", r.creadaPor?.nombre ?? ""], ["Observación", r.observacion ?? ""],
  ];
  if (r.estado === "ANULADA") datos.push(["Motivo de anulación", r.motivoAnulacion ?? ""]);
  return [
    { nombre: "Relación", encabezado: ["Dato", "Valor"], filas: datos, anchos: [28, 40] },
    { nombre: "Soportes", encabezado: ["Fecha gasto", "Colaborador", "Rubro", "Cuenta Siesa", "Tipo", "Tercero", "NIT / CC", "Número", "Detalle", "Valor"], filas: soportes, anchos: [12, 24, 24, 14, 20, 28, 14, 14, 36, 14] },
    { nombre: "Por rubro", encabezado: ["Cuenta Siesa", "Rubro", "Soportes", "Valor"], filas: rubros, anchos: [14, 30, 10, 16] },
  ];
}
