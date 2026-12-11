// ==========================================================
// Caja menor Bink — lógica PURA de saldos y estados (sin Prisma).
// Todo lo que decide cuánto debe un titular vive aquí para poder probarlo
// con `node --test`. Las fechas viajan como texto "AAAA-MM-DD" (día de
// Colombia); los valores son pesos enteros.
//
// Dos saldos por transferencia:
//   comprometido = valor − soportes (EN_REVISION + APROBADO) − reintegros
//                  → define el estado y lo que el titular aún puede legalizar.
//   contable     = valor − soportes APROBADOS − reintegros
//                  → arqueo, tablero y "saldo pendiente".
// Un soporte RECHAZADO no cuenta en ninguno (el rechazo "devuelve" el saldo).
// Los reintegros cuentan de inmediato (conciliados o no).
//
// Estado (calculado, nunca guardado), en este orden de precedencia:
//   1. LEGALIZADA  contable = 0.
//   2. EN_REVISION comprometido ≤ 0 (el titular ya cubrió todo) y queda algo
//                  sin aprobar. Nunca se marca Vencida: falta Contabilidad, no él.
//   3. VENCIDA     días transcurridos ≥ plazoDias y comprometido > 0.
//                  Días = días calendario entre la fecha de la transferencia y
//                  HOY en Bogotá. Con plazo 5, una transferencia del 1-dic está
//                  al día hasta el 5-dic y es Vencida desde el 6-dic (5 días).
//   4. PENDIENTE   sin soportes vigentes (no rechazados) ni reintegros.
//   5. PARCIAL     tiene algo, pero comprometido > 0.
// ==========================================================

export type EstadoSoporte = "EN_REVISION" | "APROBADO" | "RECHAZADO";
export type EstadoTransferencia = "PENDIENTE" | "PARCIAL" | "EN_REVISION" | "LEGALIZADA" | "VENCIDA";

export const ESTADOS_TRANSFERENCIA: readonly EstadoTransferencia[] = [
  "PENDIENTE", "PARCIAL", "EN_REVISION", "LEGALIZADA", "VENCIDA",
];

export const ETIQUETA_ESTADO: Record<EstadoTransferencia, string> = {
  PENDIENTE: "Pendiente",
  PARCIAL: "Parcial",
  EN_REVISION: "En revisión",
  LEGALIZADA: "Legalizada",
  VENCIDA: "Vencida",
};

/** Lo mínimo de una transferencia para calcular saldos y estado. */
export interface MovimientosTransferencia {
  fecha: string; // AAAA-MM-DD
  valor: number;
  /** Partes de soportes aplicadas a esta transferencia, con el estado de su soporte. */
  aplicaciones: { valor: number; estado: EstadoSoporte }[];
  reintegros: { valor: number }[];
}

export interface SaldosTransferencia {
  valor: number;
  enRevision: number; // aplicado por soportes EN_REVISION
  aprobado: number; // aplicado por soportes APROBADO
  reintegrado: number;
  comprometido: number;
  contable: number;
  /** Nº de aplicaciones de soportes no rechazados. */
  soportesVigentes: number;
}

export interface EstadoCalculado {
  estado: EstadoTransferencia;
  saldos: SaldosTransferencia;
  diasTranscurridos: number;
  /** Primer día (AAAA-MM-DD) en que la transferencia cuenta como vencida si sigue con saldo. */
  fechaVencimiento: string;
  /** Días que faltan para vencer (negativo si ya pasó). */
  diasParaVencer: number;
}

const ZONA = "America/Bogota";
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Hoy en Colombia como "AAAA-MM-DD". */
export function hoyBogota(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(ahora);
}

/** ¿Es "AAAA-MM-DD" y una fecha real del calendario? */
export function esFechaValida(s: string): boolean {
  const m = RE_FECHA.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

function aUtc(s: string): number {
  if (!esFechaValida(s)) throw new Error(`Fecha inválida: ${s}`);
  const [a, m, d] = s.split("-").map(Number) as [number, number, number];
  return Date.UTC(a, m - 1, d);
}

/** Días calendario de `desde` a `hasta` (ambas "AAAA-MM-DD"). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aUtc(hasta) - aUtc(desde)) / 86_400_000);
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(aUtc(fecha) + dias * 86_400_000).toISOString().slice(0, 10);
}

/** Columna @db.Date de Prisma (medianoche UTC) → "AAAA-MM-DD". */
export function fechaIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** "AAAA-MM-DD" → Date para guardar en una columna @db.Date. */
export function fechaDb(s: string): Date {
  return new Date(aUtc(s));
}

export function calcularSaldos(t: MovimientosTransferencia): SaldosTransferencia {
  let enRevision = 0;
  let aprobado = 0;
  let soportesVigentes = 0;
  for (const a of t.aplicaciones) {
    if (a.estado === "EN_REVISION") { enRevision += a.valor; soportesVigentes++; }
    else if (a.estado === "APROBADO") { aprobado += a.valor; soportesVigentes++; }
  }
  const reintegrado = t.reintegros.reduce((s, r) => s + r.valor, 0);
  return {
    valor: t.valor,
    enRevision,
    aprobado,
    reintegrado,
    comprometido: t.valor - enRevision - aprobado - reintegrado,
    contable: t.valor - aprobado - reintegrado,
    soportesVigentes,
  };
}

export function estadoTransferencia(t: MovimientosTransferencia, hoy: string, plazoDias: number): EstadoCalculado {
  const saldos = calcularSaldos(t);
  const diasTranscurridos = diasEntre(t.fecha, hoy);
  const fechaVencimiento = sumarDias(t.fecha, plazoDias);
  const diasParaVencer = diasEntre(hoy, fechaVencimiento);
  let estado: EstadoTransferencia;
  if (saldos.contable <= 0) estado = "LEGALIZADA";
  else if (saldos.comprometido <= 0) estado = "EN_REVISION";
  else if (diasTranscurridos >= plazoDias) estado = "VENCIDA";
  else if (saldos.soportesVigentes === 0 && t.reintegros.length === 0) estado = "PENDIENTE";
  else estado = "PARCIAL";
  return { estado, saldos, diasTranscurridos, fechaVencimiento, diasParaVencer };
}

// ---------------- Resumen por colaborador y KPIs ----------------

export interface TransferenciaCalculada extends EstadoCalculado {
  id: number;
  consecutivo: string;
  fecha: string;
  titularId: number;
}

export interface ResumenColaborador {
  titularId: number;
  transferido: number;
  legalizadoAprobado: number;
  enRevision: number;
  reintegrado: number;
  saldoContable: number;
  saldoComprometido: number;
  nTransferencias: number;
  nVencidas: number;
  valorVencido: number; // saldo contable de las vencidas
  /** La transferencia más antigua que no está Legalizada. */
  masAntiguaSinLegalizar: { id: number; consecutivo: string; fecha: string; dias: number } | null;
}

export function resumirColaborador(titularId: number, ts: TransferenciaCalculada[]): ResumenColaborador {
  const r: ResumenColaborador = {
    titularId, transferido: 0, legalizadoAprobado: 0, enRevision: 0, reintegrado: 0,
    saldoContable: 0, saldoComprometido: 0, nTransferencias: 0, nVencidas: 0, valorVencido: 0,
    masAntiguaSinLegalizar: null,
  };
  for (const t of ts) {
    r.nTransferencias++;
    r.transferido += t.saldos.valor;
    r.legalizadoAprobado += t.saldos.aprobado;
    r.enRevision += t.saldos.enRevision;
    r.reintegrado += t.saldos.reintegrado;
    r.saldoContable += t.saldos.contable;
    r.saldoComprometido += t.saldos.comprometido;
    if (t.estado === "VENCIDA") { r.nVencidas++; r.valorVencido += t.saldos.contable; }
    if (t.estado !== "LEGALIZADA") {
      const m = r.masAntiguaSinLegalizar;
      if (!m || t.fecha < m.fecha || (t.fecha === m.fecha && t.id < m.id)) {
        r.masAntiguaSinLegalizar = { id: t.id, consecutivo: t.consecutivo, fecha: t.fecha, dias: t.diasTranscurridos };
      }
    }
  }
  return r;
}

export interface KpisCajaMenor {
  transferido: number;
  legalizado: number; // soportes aprobados
  reintegrado: number;
  pendiente: number; // saldo contable
  vencido: number; // saldo contable de transferencias vencidas
  enRevision: number; // valor aplicado por soportes en revisión
  nTransferencias: number;
  nVencidas: number;
}

export function calcularKpis(ts: TransferenciaCalculada[]): KpisCajaMenor {
  const k: KpisCajaMenor = { transferido: 0, legalizado: 0, reintegrado: 0, pendiente: 0, vencido: 0, enRevision: 0, nTransferencias: 0, nVencidas: 0 };
  for (const t of ts) {
    k.nTransferencias++;
    k.transferido += t.saldos.valor;
    k.legalizado += t.saldos.aprobado;
    k.reintegrado += t.saldos.reintegrado;
    k.pendiente += t.saldos.contable;
    k.enRevision += t.saldos.enRevision;
    if (t.estado === "VENCIDA") { k.nVencidas++; k.vencido += t.saldos.contable; }
  }
  return k;
}

// ---------------- Consecutivo ----------------

/** "CM-2026-0001". */
export function formatoConsecutivo(anio: number, n: number): string {
  return `CM-${anio}-${String(n).padStart(4, "0")}`;
}

/** Número del consecutivo ("CM-2026-0042" → 42) o null si no tiene el formato. */
export function numeroDeConsecutivo(c: string): number | null {
  const m = /^CM-\d{4}-(\d{4,})$/.exec(c);
  return m ? Number(m[1]) : null;
}

/**
 * Siguiente consecutivo del año a partir de los existentes de ese año.
 * Usa el MÁXIMO numérico (no el orden de texto, que falla pasado 9999).
 * Como las transferencias no se borran, max + 1 nunca salta ni reutiliza.
 */
export function siguienteConsecutivo(anio: number, existentes: readonly string[]): string {
  let max = 0;
  for (const c of existentes) {
    if (!c.startsWith(`CM-${anio}-`)) continue;
    const n = numeroDeConsecutivo(c);
    if (n != null && n > max) max = n;
  }
  return formatoConsecutivo(anio, max + 1);
}
