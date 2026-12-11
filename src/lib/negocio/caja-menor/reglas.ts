// ==========================================================
// Caja menor Bink — reglas de negocio PURAS y esquemas de entrada (zod).
// Sin Prisma: las funciones del servidor les pasan los datos ya leídos dentro
// de la transacción. Lanzan ErrorCajaMenor, cuyo mensaje se muestra tal cual.
// ==========================================================
import { z } from "zod";
import { esFechaValida, type EstadoSoporte } from "./saldos";

/** Error de negocio: su mensaje es apto para mostrarse al usuario. */
export class ErrorCajaMenor extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorCajaMenor";
  }
}

export const TIPOS_SOPORTE = ["RECIBO_CAJA_MENOR", "FACTURA_ELECTRONICA", "CUENTA_COBRO"] as const;
export type TipoSoporte = (typeof TIPOS_SOPORTE)[number];
export const ETIQUETA_TIPO_SOPORTE: Record<TipoSoporte, string> = {
  RECIBO_CAJA_MENOR: "Recibo de caja menor",
  FACTURA_ELECTRONICA: "Factura electrónica",
  CUENTA_COBRO: "Cuenta de cobro",
};
export const ORIGENES_TRANSFERENCIA = ["MANUAL", "EXTRACTO", "SALDO_INICIAL"] as const;
export type OrigenTransferencia = (typeof ORIGENES_TRANSFERENCIA)[number];

/** Rol con el que actúa quien aprueba o rechaza un soporte. */
export type RolRevision = "CONTABILIDAD" | "GERENCIA";

/** El archivo es obligatorio salvo en el recibo de caja menor (el recibo digital es el soporte). */
export function archivoObligatorio(tipo: TipoSoporte): boolean {
  return tipo !== "RECIBO_CAJA_MENOR";
}

// ---------------- Helpers de texto ----------------

/** "$ 45.401" / "45401" / "45.401,00" → 45401. null si no es un entero positivo. */
export function pesosDesdeTexto(v: unknown): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  const limpio = v.trim().replace(/,00$/, "").replace(/[$\s.]/g, "");
  if (!/^\d{1,12}$/.test(limpio)) return null;
  const n = Number(limpio);
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

/** NIT/CC para comparar: solo dígitos y letras, en mayúscula ("900.123.456-7" → "9001234567"). */
export function normalizarDocumento(s: string): string {
  return s.normalize("NFKD").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

/** Clave de posible duplicado (NIT + número). null si falta alguno. */
export function claveDuplicado(terceroDoc: string, numero: string | null | undefined): string | null {
  const d = normalizarDocumento(terceroDoc);
  const n = numero ? normalizarDocumento(numero) : "";
  return d && n ? `${d}|${n}` : null;
}

// ---------------- Esquemas de entrada ----------------

const pesos = z.preprocess(
  (v) => pesosDesdeTexto(v) ?? v,
  z.number({ invalid_type_error: "El valor debe ser un número entero de pesos." })
    .int("El valor debe ser en pesos enteros.")
    .positive("El valor debe ser mayor que cero.")
    .max(2_000_000_000, "El valor es demasiado grande."),
);
const fecha = z.string().trim().refine(esFechaValida, "Fecha inválida (use AAAA-MM-DD).");
const texto = (min: number, max: number, campo: string) =>
  z.string().trim()
    .min(min, `${campo}: mínimo ${min} caracteres.`)
    .max(max, `${campo}: máximo ${max} caracteres.`)
    // Sin caracteres de control (evita basura en PDF/Excel/correo).
    .refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), `${campo}: contiene caracteres no permitidos.`);
const opcional = (max: number, campo: string) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), texto(1, max, campo).optional());
const id = z.coerce.number().int().positive();

export const transferenciaSchema = z.object({
  titularId: id,
  fecha,
  valor: pesos, // sin tope: el tope aplica solo a los soportes
  refBink: opcional(40, "Referencia Bink"),
  concepto: texto(3, 200, "Concepto"),
});
export type TransferenciaInput = z.input<typeof transferenciaSchema>;

export const saldoInicialSchema = z.object({
  titularId: id,
  valor: pesos,
  fecha: fecha.default("2026-10-31"),
  concepto: texto(3, 200, "Concepto").default("Saldo inicial al 31-oct-2026"),
});
export type SaldoInicialInput = z.input<typeof saldoInicialSchema>;

export const aplicacionSchema = z.object({ transferenciaId: id, valor: pesos });

export const soporteSchema = z.object({
  tipo: z.enum(TIPOS_SOPORTE, { errorMap: () => ({ message: "Tipo de soporte inválido." }) }),
  rubroId: id,
  fechaGasto: fecha,
  valor: pesos,
  tercero: texto(2, 150, "Tercero"),
  terceroDoc: texto(3, 30, "NIT o cédula").refine((s) => normalizarDocumento(s).length >= 3, "NIT o cédula inválido."),
  detalle: texto(3, 500, "Detalle"),
  numero: opcional(40, "Número"),
  cufe: opcional(120, "CUFE"),
  justificacion: opcional(1000, "Justificación"),
  aplicaciones: z.array(aplicacionSchema).min(1, "Elija al menos una transferencia.").max(20, "Demasiadas transferencias."),
});
export type SoporteInput = z.input<typeof soporteSchema>;
export type SoporteDatos = z.output<typeof soporteSchema>;

export const reintegroSchema = z.object({
  /** Solo lo usa quien tiene cajamenor.gestionar; el titular siempre reintegra lo suyo. */
  titularId: id.optional(),
  transferenciaId: id,
  fecha,
  valor: pesos,
  referencia: opcional(80, "Referencia"),
});
export type ReintegroInput = z.input<typeof reintegroSchema>;

export const motivoSchema = texto(5, 500, "Motivo");

export const rubroSchema = z.object({
  nombre: texto(2, 80, "Nombre"),
  cuentaSiesa: z.string().trim().max(20, "Cuenta Siesa: máximo 20 caracteres.")
    .refine((s) => s === "" || /^[0-9A-Za-z.\-]+$/.test(s), "Cuenta Siesa: solo dígitos, letras, punto o guion.").default(""),
  orden: z.coerce.number().int().min(0).max(9999).default(0),
  activo: z.boolean().default(true),
});
export type RubroInput = z.input<typeof rubroSchema>;

export const configSchema = z.object({
  plazoDias: z.coerce.number().int().min(1, "El plazo debe ser de al menos 1 día.").max(90, "Plazo máximo: 90 días."),
  topeSoporte: pesos,
  formatoCodigo: z.string().trim().max(30).default(""),
  formatoVersion: z.string().trim().max(10).default("1"),
  formatoFecha: z.preprocess((v) => (v === "" ? null : v), fecha.nullable()).default(null),
});
export type ConfigInput = z.input<typeof configSchema>;

export const titularSchema = z.object({
  nombre: texto(3, 120, "Nombre"),
  documento: opcional(20, "Documento"),
  nombreExtracto: opcional(120, "Nombre en el extracto"),
  usuarioId: z.preprocess((v) => (v === "" || v === undefined ? null : v), id.nullable()),
  esTarjetaMadre: z.boolean().default(false),
  activo: z.boolean().default(true),
});
export type TitularInput = z.input<typeof titularSchema>;

/** Valida con zod y convierte el primer error en ErrorCajaMenor. */
export function parsear<S extends z.ZodTypeAny>(schema: S, datos: unknown): z.output<S> {
  const r = schema.safeParse(datos);
  if (!r.success) throw new ErrorCajaMenor(r.error.issues[0]?.message ?? "Datos inválidos.");
  return r.data;
}

// ---------------- Reglas ----------------

/**
 * Tope por soporte: si valor > tope exige justificación y marca sobreTope
 * (necesitará aprobación de Gerencia además de Contabilidad).
 */
export function reglaTope(valor: number, tope: number, justificacion: string | null | undefined): { sobreTope: boolean } {
  if (valor <= tope) return { sobreTope: false };
  if (!justificacion || justificacion.trim().length < 10) {
    throw new ErrorCajaMenor(`El soporte supera el tope de $${tope.toLocaleString("es-CO")}: escriba una justificación (mínimo 10 caracteres).`);
  }
  return { sobreTope: true };
}

/**
 * Valida el reparto de un soporte entre transferencias.
 * `disponible` = saldo comprometido de cada transferencia del MISMO titular,
 * sin contar lo que este mismo soporte ya tenía aplicado (al editar).
 * Una transferencia ausente del mapa no es del titular (o no existe).
 */
export function validarAplicaciones(
  valorSoporte: number,
  aplicaciones: readonly { transferenciaId: number; valor: number }[],
  disponible: ReadonlyMap<number, number>,
): void {
  if (aplicaciones.length === 0) throw new ErrorCajaMenor("Elija al menos una transferencia.");
  const vistos = new Set<number>();
  let suma = 0;
  for (const a of aplicaciones) {
    if (vistos.has(a.transferenciaId)) throw new ErrorCajaMenor("Una transferencia aparece dos veces en el reparto.");
    vistos.add(a.transferenciaId);
    if (!Number.isSafeInteger(a.valor) || a.valor <= 0) throw new ErrorCajaMenor("Cada valor aplicado debe ser un entero mayor que cero.");
    const d = disponible.get(a.transferenciaId);
    if (d === undefined) throw new ErrorCajaMenor("Alguna transferencia no existe o no es suya.");
    if (a.valor > d) {
      throw new ErrorCajaMenor(`El valor aplicado supera el saldo por legalizar de la transferencia ($${Math.max(d, 0).toLocaleString("es-CO")}).`);
    }
    suma += a.valor;
  }
  if (suma !== valorSoporte) {
    throw new ErrorCajaMenor(`La suma aplicada ($${suma.toLocaleString("es-CO")}) debe ser igual al valor del soporte ($${valorSoporte.toLocaleString("es-CO")}).`);
  }
}

/** Un reintegro no puede dejar el saldo comprometido de la transferencia en negativo. */
export function validarReintegro(valor: number, comprometido: number): void {
  if (comprometido <= 0) throw new ErrorCajaMenor("Esta transferencia no tiene saldo por reintegrar.");
  if (valor > comprometido) {
    throw new ErrorCajaMenor(`El reintegro supera el saldo de la transferencia ($${comprometido.toLocaleString("es-CO")}).`);
  }
}

/** Al editar una transferencia la fecha no cambia de año: el consecutivo CM-AAAA-NNNN no se renumera. */
export function validarMismoAnio(fechaNueva: string, fechaActual: string, consecutivo: string): void {
  if (fechaNueva.slice(0, 4) !== fechaActual.slice(0, 4)) {
    throw new ErrorCajaMenor(`La fecha debe seguir en ${fechaActual.slice(0, 4)}: el consecutivo ${consecutivo} no cambia de año.`);
  }
}

/** Fecha no futura (Bogotá). */
export function validarNoFutura(fecha: string, hoy: string, campo = "La fecha"): void {
  if (fecha > hoy) throw new ErrorCajaMenor(`${campo} no puede ser futura.`);
}

export interface SoporteParaRevision {
  estado: EstadoSoporte;
  sobreTope: boolean;
  aprobContabilidadPorId: number | null;
  aprobGerenciaPorId: number | null;
  registradoPorId: number | null;
  /** Usuario vinculado al titular dueño del soporte. */
  titularUsuarioId: number | null;
}

/** Quien legalizó (o el titular) no revisa su propio soporte. */
function exigirNoPropio(s: SoporteParaRevision, usuarioId: number): void {
  if (s.titularUsuarioId === usuarioId || s.registradoPorId === usuarioId) {
    throw new ErrorCajaMenor("No puede revisar un soporte propio: debe hacerlo otra persona.");
  }
}

/**
 * Decide el efecto de una aprobación.
 * - Contabilidad aprueba cualquier soporte EN_REVISION.
 * - Gerencia solo aprueba soportes sobreTope.
 * - Sobre el tope se necesitan las DOS aprobaciones, de personas distintas;
 *   queda APROBADO cuando llega la segunda (en cualquier orden).
 */
export function decidirAprobacion(
  s: SoporteParaRevision,
  como: RolRevision,
  usuarioId: number,
): { campo: "CONTABILIDAD" | "GERENCIA"; nuevoEstado: EstadoSoporte } {
  if (s.estado !== "EN_REVISION") throw new ErrorCajaMenor("Solo se aprueban soportes en revisión.");
  exigirNoPropio(s, usuarioId);
  if (como === "GERENCIA") {
    if (!s.sobreTope) throw new ErrorCajaMenor("Gerencia solo aprueba soportes sobre el tope.");
    if (s.aprobGerenciaPorId != null) throw new ErrorCajaMenor("Gerencia ya aprobó este soporte.");
    if (s.aprobContabilidadPorId === usuarioId) throw new ErrorCajaMenor("La misma persona no puede dar las dos aprobaciones.");
    return { campo: "GERENCIA", nuevoEstado: s.aprobContabilidadPorId != null ? "APROBADO" : "EN_REVISION" };
  }
  if (s.aprobContabilidadPorId != null) throw new ErrorCajaMenor("Contabilidad ya aprobó este soporte.");
  if (s.aprobGerenciaPorId === usuarioId) throw new ErrorCajaMenor("La misma persona no puede dar las dos aprobaciones.");
  const listo = !s.sobreTope || s.aprobGerenciaPorId != null;
  return { campo: "CONTABILIDAD", nuevoEstado: listo ? "APROBADO" : "EN_REVISION" };
}

/** Contabilidad rechaza cualquier soporte en revisión; Gerencia solo los sobre el tope. */
export function validarRechazo(s: SoporteParaRevision, como: RolRevision, usuarioId: number): void {
  if (s.estado !== "EN_REVISION") throw new ErrorCajaMenor("Solo se rechazan soportes en revisión.");
  exigirNoPropio(s, usuarioId);
  if (como === "GERENCIA" && !s.sobreTope) throw new ErrorCajaMenor("Gerencia solo revisa soportes sobre el tope.");
}

/** Solo un soporte APROBADO se reversa (vuelve a EN_REVISION y pierde sus aprobaciones). */
export function validarReversa(s: SoporteParaRevision, usuarioId: number): void {
  if (s.estado !== "APROBADO") throw new ErrorCajaMenor("Solo se reversan soportes aprobados.");
  exigirNoPropio(s, usuarioId);
}

/**
 * El dueño edita o elimina solo mientras está EN_REVISION. Al editar se borran
 * las aprobaciones parciales que tuviera (ver soportes.ts).
 */
export function validarEdicionPorDuenio(estado: EstadoSoporte): void {
  if (estado !== "EN_REVISION") {
    throw new ErrorCajaMenor(estado === "APROBADO"
      ? "El soporte ya fue aprobado y está bloqueado. Solo Contabilidad puede reversarlo."
      : "El soporte fue rechazado: registre uno nuevo.");
  }
}
