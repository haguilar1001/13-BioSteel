// ==========================================================
// Caja menor Bink — fondos fijos y reposiciones: reglas PURAS (sin Prisma).
//
// Fondo fijo (por ciudad): se entrega un monto a la responsable; ella gasta
// (soportes y recibos con fondoId, mismas reglas de tope/revisión que los
// anticipos) y pide REPOSICIÓN. Contabilidad la aprueba y se paga desde la
// cuenta bancaria de la empresa (por defecto); al quedar PAGADA los gastos
// quedan repuestos y el disponible vuelve al monto.
//
// Saldo de un fondo (gastos = soportes del fondo):
//   gastado no repuesto = EN_REVISION + APROBADO cuya reposición no está PAGADA
//   disponible          = monto − gastado no repuesto
//   % usado             = gastado no repuesto / monto
// Semáforo: AGOTADO si disponible ≤ 0; AVISO si % usado ≥ umbral; si no, OK.
// Un gasto que deja el disponible de un fondo de CIUDAD en negativo se rechaza
// (como el cupo de SanitHelp). El fondo PRINCIPAL no bloquea (ver
// `validarGastoEnFondo`).
//
// Fondo principal (tarjeta madre, Andrea): su "gasto" es todo lo que salió de
// la tarjeta madre y la empresa aún no ha repuesto:
//   monto = saldo tarjeta madre (digitado)
//         + anticipos pendientes por legalizar (saldo contable de todas las transferencias)
//         + gastos legalizados (APROBADOS) de anticipos aún no repuestos por la empresa
//         + gastos directos del fondo principal (aprobados + en revisión) no repuestos
// Las reposiciones de los fondos de ciudad salen de la cuenta bancaria de la
// empresa: NO tocan el fondo principal ni su arqueo.
//
// Arqueo de un fondo de ciudad:
//   monto = saldo de su tarjeta (digitado) + gastos no repuestos
//           (en revisión + aprobados sin reposición + en reposición solicitada/aprobada).
//
// Arqueo "a una fecha": mismo criterio que reportes.ts (estado ACTUAL del
// soporte, fecha del gasto ≤ corte; repuesto si su reposición está PAGADA con
// fecha de pago ≤ corte).
// ==========================================================
import { z } from "zod";
import { ErrorCajaMenor } from "./reglas";
import { saldoACorte, type TransferenciaParaCorte } from "./reportes";
import { esFechaValida, type EstadoSoporte } from "./saldos";

export const ESTADOS_REPOSICION = ["SOLICITADA", "APROBADA", "PAGADA", "RECHAZADA", "ANULADA"] as const;
export type EstadoReposicion = (typeof ESTADOS_REPOSICION)[number];
export const ETIQUETA_ESTADO_REPOSICION: Record<EstadoReposicion, string> = {
  SOLICITADA: "Solicitada", APROBADA: "Aprobada", PAGADA: "Pagada", RECHAZADA: "Rechazada", ANULADA: "Anulada",
};
export const ORIGENES_PAGO = ["CUENTA_BANCARIA", "TARJETA_MADRE"] as const;
export type OrigenPago = (typeof ORIGENES_PAGO)[number];
export const ETIQUETA_ORIGEN_PAGO: Record<OrigenPago, string> = {
  CUENTA_BANCARIA: "Cuenta bancaria de la empresa", TARJETA_MADRE: "Tarjeta madre",
};
/** Estados en que la reposición "tiene" sus gastos (los demás los liberan). */
export const REPOSICION_VIGENTE: readonly EstadoReposicion[] = ["SOLICITADA", "APROBADA", "PAGADA"];

export type Semaforo = "OK" | "AVISO" | "AGOTADO";
export const ETIQUETA_SEMAFORO: Record<Semaforo, string> = { OK: "Disponible", AVISO: "En aviso", AGOTADO: "Agotado" };
export const UMBRAL_DEFECTO = 70;

// ---------------- Esquemas ----------------

const id = z.coerce.number().int().positive();
const pesos = z.coerce.number({ invalid_type_error: "El valor debe ser un número entero de pesos." })
  .int("El valor debe ser en pesos enteros.").positive("El valor debe ser mayor que cero.").max(2_000_000_000, "El valor es demasiado grande.");
const sinControl = (s: string) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s);
const texto = (min: number, max: number, campo: string) =>
  z.string().trim().min(min, `${campo}: mínimo ${min} caracteres.`).max(max, `${campo}: máximo ${max} caracteres.`)
    .refine(sinControl, `${campo}: contiene caracteres no permitidos.`);
const opcional = (max: number, campo: string) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), texto(1, max, campo).optional());
const fecha = z.string().trim().refine(esFechaValida, "Fecha inválida (use AAAA-MM-DD).");

export const fondoSchema = z.object({
  nombre: texto(3, 80, "Nombre"),
  ciudad: texto(2, 60, "Ciudad"),
  titularId: id,
  monto: pesos,
  umbralPct: z.coerce.number().int().min(1, "Umbral entre 1 y 100 %.").max(100, "Umbral entre 1 y 100 %.").default(UMBRAL_DEFECTO),
  esPrincipal: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()).default(false),
  activo: z.preprocess((v) => (v === undefined ? true : v === "on" || v === "true" || v === true), z.boolean()).default(true),
});
export type FondoInput = z.input<typeof fondoSchema>;

export const solicitudReposicionSchema = z.object({
  fondoId: id,
  /** Vacío/omitido = todos los gastos aprobados no repuestos del fondo. */
  soporteIds: z.array(id).max(2000, "Demasiados gastos en una reposición.").optional(),
  observacion: opcional(500, "Observación"),
});
export type SolicitudReposicionInput = z.input<typeof solicitudReposicionSchema>;

export const pagoReposicionSchema = z.object({
  fechaPago: fecha,
  /** Debe ser igual al total de la reposición. */
  valor: pesos,
  refPago: opcional(80, "Referencia del pago"),
  origenPago: z.enum(ORIGENES_PAGO, { errorMap: () => ({ message: "Origen del pago inválido." }) }).default("CUENTA_BANCARIA"),
});
export type PagoReposicionInput = z.input<typeof pagoReposicionSchema>;

export const arqueoSchema = z.object({
  fecha: fecha.optional(),
  /** Saldo de la tarjeta según la app Bink, digitado (puede ser 0). */
  saldoTarjeta: z.coerce.number().int("Saldo en pesos enteros.").min(0, "El saldo no puede ser negativo.").max(2_000_000_000),
});
export type ArqueoInput = z.input<typeof arqueoSchema>;

// ---------------- Saldo y semáforo ----------------

export interface GastoFondo {
  valor: number;
  estado: EstadoSoporte;
  /** Reposición vigente que lo incluye (null = sin reposición). */
  reposicion: { estado: EstadoReposicion } | null;
}

export interface SaldoFondo {
  monto: number;
  umbralPct: number;
  /** Soportes en revisión. */
  enRevision: number;
  /** Aprobados que aún no están en una reposición (listos para solicitarla). */
  aprobadoSinReposicion: number;
  /** Aprobados dentro de una reposición SOLICITADA o APROBADA (aún no pagada). */
  enReposicion: number;
  /** Informativo: aprobados ya repuestos (reposición PAGADA). */
  repuesto: number;
  gastadoNoRepuesto: number;
  disponible: number;
  /** 0–100+ (entero redondeado hacia abajo). */
  pctUsado: number;
  semaforo: Semaforo;
}

export function semaforoFondo(monto: number, usado: number, umbralPct: number): Semaforo {
  if (monto - usado <= 0) return "AGOTADO";
  if (usado * 100 >= umbralPct * monto) return "AVISO";
  return "OK";
}

/** ¿El gasto está repuesto (su reposición quedó PAGADA)? */
export const esRepuesto = (g: Pick<GastoFondo, "reposicion">): boolean => g.reposicion?.estado === "PAGADA";

export function calcularSaldoFondo(monto: number, umbralPct: number, gastos: readonly GastoFondo[]): SaldoFondo {
  let enRevision = 0, aprobadoSinReposicion = 0, enReposicion = 0, repuesto = 0;
  for (const g of gastos) {
    if (g.estado === "EN_REVISION") enRevision += g.valor;
    else if (g.estado === "APROBADO") {
      if (esRepuesto(g)) repuesto += g.valor;
      else if (g.reposicion) enReposicion += g.valor;
      else aprobadoSinReposicion += g.valor;
    }
  }
  const gastadoNoRepuesto = enRevision + aprobadoSinReposicion + enReposicion;
  return saldoDesdeUsado(monto, umbralPct, gastadoNoRepuesto, { enRevision, aprobadoSinReposicion, enReposicion, repuesto });
}

function saldoDesdeUsado(
  monto: number, umbralPct: number, usado: number,
  partes: Pick<SaldoFondo, "enRevision" | "aprobadoSinReposicion" | "enReposicion" | "repuesto">,
): SaldoFondo {
  return {
    monto, umbralPct, ...partes, gastadoNoRepuesto: usado, disponible: monto - usado,
    pctUsado: monto > 0 ? Math.floor((usado * 100) / monto) : 0, semaforo: semaforoFondo(monto, usado, umbralPct),
  };
}

/**
 * Valida un gasto nuevo (o editado) contra el fondo.
 * - El fondo debe existir, estar activo y ser de la titular que legaliza.
 * - Fondo de ciudad: si el gasto deja el disponible < 0 se rechaza (cupo).
 *   `disponibleSinEste` = disponible sin contar este soporte (al editar).
 * - Fondo principal: NO bloquea. Su disponible depende de los anticipos de
 *   todos los colaboradores (que no se bloquean) y del saldo real de la
 *   tarjeta; rechazar la legalización de un gasto ya hecho solo lo escondería.
 *   Devuelve un aviso si queda en negativo.
 */
export function validarGastoEnFondo(
  fondo: { activo: boolean; titularId: number; esPrincipal: boolean; nombre: string } | null,
  titularId: number,
  valor: number,
  disponibleSinEste: number,
): { avisos: string[] } {
  if (!fondo || fondo.titularId !== titularId) throw new ErrorCajaMenor("El fondo no existe o no está a su cargo.");
  if (!fondo.activo) throw new ErrorCajaMenor(`El fondo ${fondo.nombre} está inactivo: no recibe gastos nuevos.`);
  const queda = disponibleSinEste - valor;
  if (queda >= 0) return { avisos: [] };
  const disp = `$${Math.max(disponibleSinEste, 0).toLocaleString("es-CO")}`;
  if (fondo.esPrincipal) return { avisos: [`El fondo principal queda en negativo (disponible ${disp}): Contabilidad debe pedir la reposición a la empresa.`] };
  throw new ErrorCajaMenor(`El gasto supera el disponible del fondo ${fondo.nombre} (${disp}). Solicite la reposición antes de registrar más gastos.`);
}

// ---------------- Consecutivo ----------------

/** "RP-2026-001". */
export function formatoReposicion(anio: number, numero: number): string {
  return `RP-${anio}-${String(numero).padStart(3, "0")}`;
}

/** Siguiente número del año: máximo + 1 (las reposiciones no se borran: nunca salta ni se reutiliza). */
export function siguienteNumeroReposicion(maximoDelAnio: number | null | undefined): number {
  return (maximoDelAnio ?? 0) + 1;
}

// ---------------- Transiciones ----------------

export interface GastoParaReposicion {
  id: number;
  estado: EstadoSoporte;
  reposicionId: number | null;
  /** Fondo del soporte (null = soporte de anticipos). */
  fondoId: number | null;
  /** ¿Tiene aplicaciones a transferencias (anticipo)? */
  esAnticipo: boolean;
  valor: number;
}

/**
 * Gastos que puede incluir una reposición del fondo:
 * - Fondo de ciudad: soportes APROBADOS del fondo sin reposición vigente.
 * - Fondo principal: además, soportes APROBADOS de anticipos (legalizaciones de
 *   colaboradores) sin reposición vigente: los repone la empresa a la tarjeta madre.
 */
export function esElegibleParaReposicion(g: GastoParaReposicion, fondo: { id: number; esPrincipal: boolean }): boolean {
  if (g.estado !== "APROBADO" || g.reposicionId != null) return false;
  if (g.fondoId === fondo.id) return true;
  return fondo.esPrincipal && g.fondoId == null && g.esAnticipo;
}

/** Valida la selección de gastos de una solicitud y devuelve el total. Sin repetidos; todos elegibles. */
export function validarGastosReposicion(
  ids: readonly number[],
  encontrados: readonly GastoParaReposicion[],
  fondo: { id: number; esPrincipal: boolean },
): { total: number } {
  if (ids.length === 0) throw new ErrorCajaMenor("No hay gastos aprobados sin reponer en este fondo.");
  if (new Set(ids).size !== ids.length) throw new ErrorCajaMenor("Un gasto aparece dos veces en la reposición.");
  const porId = new Map(encontrados.map((g) => [g.id, g]));
  let total = 0;
  for (const i of ids) {
    const g = porId.get(i);
    if (!g || (g.fondoId !== fondo.id && !(fondo.esPrincipal && g.fondoId == null && g.esAnticipo))) {
      throw new ErrorCajaMenor(`El soporte ${i} no es un gasto de este fondo.`);
    }
    if (g.estado !== "APROBADO") throw new ErrorCajaMenor(`El soporte ${i} no está aprobado.`);
    if (g.reposicionId != null) throw new ErrorCajaMenor(`El soporte ${i} ya está en otra reposición.`);
    total += g.valor;
  }
  return { total };
}

export interface ReposicionParaTransicion {
  estado: EstadoReposicion;
  solicitadaPorId: number | null;
  /** Usuario vinculado a la responsable ACTUAL del fondo. */
  responsableUsuarioId: number | null;
  /** Usuario vinculado a la responsable guardada en la reposición al solicitarla (puede diferir si el fondo cambió de responsable). */
  titularUsuarioId?: number | null;
}

/** ¿El usuario es responsable del fondo (hoy o al solicitar) o solicitó la reposición? */
export const esParteDeReposicion = (r: ReposicionParaTransicion, usuarioId: number): boolean =>
  r.responsableUsuarioId === usuarioId || r.titularUsuarioId === usuarioId || r.solicitadaPorId === usuarioId;

/** Contabilidad aprueba una SOLICITADA. Nadie aprueba la reposición de su propio fondo ni la que solicitó. */
export function validarAprobacionReposicion(r: ReposicionParaTransicion, usuarioId: number): void {
  if (r.estado !== "SOLICITADA") throw new ErrorCajaMenor("Solo se aprueban reposiciones solicitadas.");
  if (esParteDeReposicion(r, usuarioId)) {
    throw new ErrorCajaMenor("No puede aprobar una reposición de su propio fondo ni una que usted solicitó: debe hacerlo otra persona.");
  }
}

/** Contabilidad rechaza una SOLICITADA (libera los gastos). */
export function validarRechazoReposicion(r: ReposicionParaTransicion): void {
  if (r.estado !== "SOLICITADA") throw new ErrorCajaMenor("Solo se rechazan reposiciones solicitadas.");
}

/**
 * Anular (libera los gastos):
 * - SOLICITADA: la responsable, quien la solicitó o Contabilidad.
 * - APROBADA: solo Contabilidad (revisar o gestionar).
 * - PAGADA, RECHAZADA, ANULADA: no.
 */
export function validarAnulacionReposicion(r: ReposicionParaTransicion, usuarioId: number, esContabilidad: boolean): void {
  const propio = esParteDeReposicion(r, usuarioId);
  if (!propio && !esContabilidad) throw new ErrorCajaMenor("La reposición no existe.");
  if (r.estado === "PAGADA") throw new ErrorCajaMenor("La reposición ya fue pagada y no se anula.");
  if (r.estado === "RECHAZADA" || r.estado === "ANULADA") throw new ErrorCajaMenor("La reposición ya está cerrada.");
  if (r.estado === "APROBADA" && !esContabilidad) throw new ErrorCajaMenor("La reposición ya fue aprobada: solo Contabilidad puede anularla.");
}

/**
 * Registrar el pago de una APROBADA: valor = total, fecha no futura y no
 * anterior a la solicitud. Ninguna reposición se paga desde la tarjeta madre.
 * Nadie registra el pago de la reposición de su propio fondo ni de una que solicitó (igual que aprobar).
 */
export function validarPagoReposicion(
  r: { estado: EstadoReposicion; total: number; fechaSolicitud: string } & ReposicionParaTransicion,
  p: { fechaPago: string; valor: number; origenPago: OrigenPago },
  hoy: string,
  usuarioId: number,
): void {
  if (r.estado !== "APROBADA") throw new ErrorCajaMenor("Solo se registra el pago de una reposición aprobada.");
  if (esParteDeReposicion(r, usuarioId)) {
    throw new ErrorCajaMenor("No puede registrar el pago de una reposición de su propio fondo ni de una que usted solicitó: debe hacerlo otra persona.");
  }
  if (p.valor !== r.total) {
    throw new ErrorCajaMenor(`El valor pagado ($${p.valor.toLocaleString("es-CO")}) debe ser igual al total de la reposición ($${r.total.toLocaleString("es-CO")}).`);
  }
  if (p.fechaPago > hoy) throw new ErrorCajaMenor("La fecha del pago no puede ser futura.");
  if (p.fechaPago < r.fechaSolicitud) throw new ErrorCajaMenor("La fecha del pago no puede ser anterior a la solicitud.");
  // Decisión del usuario: TODA reposición (principal o de ciudad) la paga la empresa desde su cuenta bancaria.
  // El enum conserva TARJETA_MADRE por si la regla cambia.
  if (p.origenPago === "TARJETA_MADRE") throw new ErrorCajaMenor("Las reposiciones no se pagan desde la tarjeta madre: las paga la empresa desde su cuenta bancaria.");
}

/** Un soporte en una reposición VIGENTE no se reversa (hay que rechazar o anular la reposición). */
export function validarFueraDeReposicion(reposicion: { consecutivo: string } | null | undefined): void {
  if (reposicion) throw new ErrorCajaMenor(`El soporte está en la reposición ${reposicion.consecutivo}: anúlela o recházela primero.`);
}

// ---------------- Arqueos ----------------

export interface GastoParaArqueo {
  /** Valor que cuenta: el del soporte (fondo) o lo aplicado a transferencias con fecha ≤ corte (anticipo). */
  valor: number;
  estado: EstadoSoporte;
  fechaGasto: string;
  /** Reposición vigente (con fecha de pago si está PAGADA). */
  reposicion: { estado: EstadoReposicion; fechaPago: string | null } | null;
}

/** ¿Seguía sin reponer al cierre del día `corte`? */
export function noRepuestoACorte(g: GastoParaArqueo, corte: string): boolean {
  return !(g.reposicion?.estado === "PAGADA" && g.reposicion.fechaPago != null && g.reposicion.fechaPago <= corte);
}

export interface ArqueoFondo {
  corte: string;
  monto: number;
  saldoTarjeta: number;
  enRevision: number;
  aprobadoSinReposicion: number;
  enReposicion: number;
  gastosNoRepuestos: number;
  /** saldoTarjeta + gastosNoRepuestos. */
  totalCuentas: number;
  /** totalCuentas − monto (+ sobrante, − faltante). */
  diferencia: number;
  cuadra: boolean;
}

/** Arqueo de un fondo de ciudad (ver cabecera). */
export function calcularArqueoFondo(monto: number, saldoTarjeta: number, gastos: readonly GastoParaArqueo[], corte: string): ArqueoFondo {
  let enRevision = 0, aprobadoSinReposicion = 0, enReposicion = 0;
  for (const g of gastos) {
    if (g.fechaGasto > corte || !noRepuestoACorte(g, corte)) continue;
    if (g.estado === "EN_REVISION") enRevision += g.valor;
    else if (g.estado === "APROBADO") {
      // Con reposición no pagada al corte (incluye la pagada DESPUÉS del corte): en reposición.
      if (g.reposicion) enReposicion += g.valor;
      else aprobadoSinReposicion += g.valor;
    }
  }
  const gastosNoRepuestos = enRevision + aprobadoSinReposicion + enReposicion;
  const totalCuentas = saldoTarjeta + gastosNoRepuestos;
  return {
    corte, monto, saldoTarjeta, enRevision, aprobadoSinReposicion, enReposicion, gastosNoRepuestos,
    totalCuentas, diferencia: totalCuentas - monto, cuadra: totalCuentas === monto,
  };
}

export interface ArqueoPrincipal {
  corte: string;
  monto: number;
  saldoTarjeta: number;
  /** Saldo contable de todas las transferencias (anticipos) al corte. */
  anticiposPendientes: number;
  /** Soportes APROBADOS de anticipos (aplicado a transferencias ≤ corte) no repuestos por la empresa. */
  anticiposLegalizadosNoRepuestos: number;
  /** Gastos directos del fondo principal APROBADOS no repuestos. */
  gastosDirectosNoRepuestos: number;
  /** Gastos directos del fondo principal EN_REVISION (ya salieron de la tarjeta). */
  gastosDirectosEnRevision: number;
  totalCuentas: number;
  diferencia: number;
  cuadra: boolean;
}

/**
 * Arqueo del fondo principal (ver cabecera).
 * `anticipos`: transferencias para saldoACorte (las de fecha > corte se ignoran).
 * `legalizaciones`: soportes de anticipos con el valor aplicado a transferencias de fecha ≤ corte.
 * `directos`: soportes del fondo principal.
 */
export function calcularArqueoPrincipal(p: {
  corte: string;
  monto: number;
  saldoTarjeta: number;
  anticipos: readonly TransferenciaParaCorte[];
  legalizaciones: readonly GastoParaArqueo[];
  directos: readonly GastoParaArqueo[];
}): ArqueoPrincipal {
  const { corte } = p;
  let anticiposPendientes = 0;
  for (const t of p.anticipos) if (t.fecha <= corte) anticiposPendientes += saldoACorte(t, corte).saldo;
  let anticiposLegalizadosNoRepuestos = 0;
  for (const g of p.legalizaciones) {
    if (g.estado === "APROBADO" && g.fechaGasto <= corte && noRepuestoACorte(g, corte)) anticiposLegalizadosNoRepuestos += g.valor;
  }
  let gastosDirectosNoRepuestos = 0, gastosDirectosEnRevision = 0;
  for (const g of p.directos) {
    if (g.fechaGasto > corte || !noRepuestoACorte(g, corte)) continue;
    if (g.estado === "APROBADO") gastosDirectosNoRepuestos += g.valor;
    else if (g.estado === "EN_REVISION") gastosDirectosEnRevision += g.valor;
  }
  const totalCuentas = p.saldoTarjeta + anticiposPendientes + anticiposLegalizadosNoRepuestos + gastosDirectosNoRepuestos + gastosDirectosEnRevision;
  return {
    corte, monto: p.monto, saldoTarjeta: p.saldoTarjeta, anticiposPendientes, anticiposLegalizadosNoRepuestos,
    gastosDirectosNoRepuestos, gastosDirectosEnRevision, totalCuentas, diferencia: totalCuentas - p.monto, cuadra: totalCuentas === p.monto,
  };
}

/**
 * Saldo/semáforo del fondo principal a hoy: "disponible" = saldo teórico de la
 * tarjeta madre = monto − (anticipos pendientes + legalizados no repuestos + directos no repuestos).
 */
export function saldoFondoPrincipal(monto: number, umbralPct: number, a: Omit<ArqueoPrincipal, "saldoTarjeta" | "totalCuentas" | "diferencia" | "cuadra" | "corte" | "monto">): SaldoFondo {
  const usado = a.anticiposPendientes + a.anticiposLegalizadosNoRepuestos + a.gastosDirectosNoRepuestos + a.gastosDirectosEnRevision;
  return saldoDesdeUsado(monto, umbralPct, usado, {
    enRevision: a.gastosDirectosEnRevision, aprobadoSinReposicion: a.anticiposLegalizadosNoRepuestos + a.gastosDirectosNoRepuestos,
    enReposicion: 0, repuesto: 0,
  });
}
