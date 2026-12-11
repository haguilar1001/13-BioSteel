// ==========================================================
// Caja menor Bink — avisos por correo: reglas PURAS (sin Prisma).
// Deciden QUÉ avisos tocan y A QUIÉN; avisos.ts los guarda y los entrega a
// quien envía el correo (plantillas + Brevo: fuera de este módulo).
//
// Unidad de aviso = una fila de AvisoCajaMenor, con clave única
// "TIPO:referencia:AAAA-MM-DD" (idempotencia: la misma clave nunca se envía
// dos veces). Un correo agrupa las unidades del mismo `grupo`.
//
//  Tipo                 Para / copia                  Cuándo · clave
//  NUEVA_TRANSFERENCIA  colaborador                   al registrarla (no saldo inicial) · T<id>:<hoy>
//  POR_VENCER           colaborador                   faltan 1–2 días para vencer · T<id>:<fechaVencimiento>
//  VENCIDA              colaborador, cc Contabilidad  estado Vencida, vencida hace ≤ 3 días · T<id>:<fechaVencimiento>
//  SOBRE_TOPE           Gerencia                      al crear/editar un soporte sobre el tope · S<id>:<hoy>
//  SOPORTE_RECHAZADO    colaborador                   al rechazarlo · S<id>:<hoy>
//  CORTE_SEMANAL        Contabilidad y Gerencia       lunes (o martes si el lunes no corrió) · semana:<lunes>
//  FONDO_UMBRAL         responsable del fondo         gasto que lleva el fondo al umbral o lo agota · F<id>-C<n>:<inicio del ciclo>
//                       (una vez por ciclo: n = reposiciones pagadas; el ciclo empieza en el último pago)
//  REPOSICION_SOLICITADA Contabilidad                 al solicitarla · RP<id>:<hoy>
//  REPOSICION_APROBADA  responsable del fondo         al aprobarla · RP<id>:<hoy>
//  REPOSICION_PAGADA    responsable del fondo         al registrar el pago · RP<id>:<hoy>
//  REPOSICION_RECHAZADA responsable del fondo         al rechazarla · RP<id>:<hoy>
//
// POR_VENCER usa "≤ 2 días" (no "= 2") y la clave usa la fecha de vencimiento:
// si el cron no corre un día, el aviso sale al siguiente y nunca se repite.
// Fechas "AAAA-MM-DD" (día de Bogotá); `hoy` siempre viene de hoyBogota().
// ==========================================================
import { diasEntre, sumarDias, type EstadoTransferencia } from "./saldos";

export const TIPOS_AVISO = [
  "NUEVA_TRANSFERENCIA", "POR_VENCER", "VENCIDA", "SOBRE_TOPE", "SOPORTE_RECHAZADO", "CORTE_SEMANAL",
  "FONDO_UMBRAL", "REPOSICION_SOLICITADA", "REPOSICION_APROBADA", "REPOSICION_PAGADA", "REPOSICION_RECHAZADA",
] as const;
export type TipoAviso = (typeof TIPOS_AVISO)[number];

/** Días antes del vencimiento en que sale "Por vencer". */
export const DIAS_AVISO_POR_VENCER = 2;
/**
 * Ventana del aviso VENCIDA: solo sale si la fecha de vencimiento fue hace
 * como máximo estos días (hoy incluido: el cron de 4 días seguidos lo alcanza).
 * Evita la ráfaga del primer arranque (saldos iniciales y transferencias que
 * vencieron hace semanas); lo más antiguo lo cubre el corte semanal.
 */
export const VENTANA_DIAS_VENCIDA = 3;
/** Reintentos máximos de un aviso con error de envío. */
export const MAX_INTENTOS_AVISO = 3;
/** Un ERROR (con intentos por usar) solo se reintenta pasado este tiempo desde su último intento. */
export const ESPERA_REINTENTO_ERROR_MIN = 60;
/** Una reserva ENVIANDO más vieja que esto se considera de un proceso caído. */
export const RESERVA_VENCIDA_MIN = 30;

export type DecisionReintentoAviso = "ENVIAR" | "ERROR_DEFINITIVO" | "ESPERAR" | "NADA";

/**
 * Qué hace el despacho con una fila (reservarAvisos aplica lo mismo en SQL):
 * - PENDIENTE: ENVIAR.
 * - ERROR: con intentos agotados, NADA (definitivo); si no, ENVIAR solo si el último intento
 *   (procesadoEn) fue hace más de ESPERA_REINTENTO_ERROR_MIN; antes, ESPERAR.
 * - ENVIANDO: reserva reciente, ESPERAR; reserva vencida con intentos agotados, ERROR_DEFINITIVO
 *   (pasa a ERROR y no se reintenta más); vencida con intentos, ENVIAR.
 * - ENVIADO / OMITIDO: NADA.
 */
export function decidirReintentoAviso(
  a: { estado: "PENDIENTE" | "ENVIANDO" | "ENVIADO" | "OMITIDO" | "ERROR"; intentos: number; reservadoEn: Date | null; procesadoEn: Date | null },
  ahora: Date,
): DecisionReintentoAviso {
  const hace = (d: Date | null): number => (d ? (ahora.getTime() - d.getTime()) / 60_000 : Infinity);
  switch (a.estado) {
    case "PENDIENTE": return "ENVIAR";
    case "ERROR":
      if (a.intentos >= MAX_INTENTOS_AVISO) return "NADA";
      return hace(a.procesadoEn) > ESPERA_REINTENTO_ERROR_MIN ? "ENVIAR" : "ESPERAR";
    case "ENVIANDO":
      if (hace(a.reservadoEn) <= RESERVA_VENCIDA_MIN) return "ESPERAR";
      return a.intentos >= MAX_INTENTOS_AVISO ? "ERROR_DEFINITIVO" : "ENVIAR";
    default: return "NADA";
  }
}

// ---------------- Datos de cada tipo (foto al encolar) ----------------

export interface DatosTransferenciaAviso {
  transferenciaId: number;
  consecutivo: string;
  titularId: number;
  titular: string;
  fecha: string;
  valor: number;
  concepto: string;
  fechaVencimiento: string; // primer día en que cuenta como vencida
  /** Saldo que el colaborador aún debe legalizar o reintegrar. */
  saldoPorLegalizar: number;
  diasParaVencer: number;
}

export interface DatosSoporteAviso {
  soporteId: number;
  titularId: number;
  titular: string;
  tipoSoporte: string;
  valor: number;
  fechaGasto: string;
  tercero: string;
  rubro: string;
  justificacion: string | null;
  /** Solo SOPORTE_RECHAZADO. */
  motivo?: string;
  /** Recibo digital, si el soporte salió de uno (RCM-000001). */
  recibo?: string | null;
  /** Transferencias a las que se aplicaba y el saldo que les vuelve a quedar (rechazo). Vacío si es gasto de un fondo. */
  transferencias: { consecutivo: string; valorAplicado: number; saldoPorLegalizar?: number }[];
  /** Gasto de un fondo fijo (fase 2): nombre y disponible tras el evento. */
  fondo?: { id: number; nombre: string; disponible: number } | null;
  /** ¿Tiene foto/PDF? (para el enlace a la imagen en el correo de Gerencia). */
  tieneArchivo: boolean;
  /** Versión del soporte (updatedAt en ms) al armar el aviso: una edición posterior genera un SOBRE_TOPE nuevo. */
  version?: number;
}

export interface FilaCorteSemanal {
  titularId: number;
  titular: string;
  saldoPendiente: number; // saldo contable
  saldoPorLegalizar: number; // saldo comprometido
  nVencidas: number;
  valorVencido: number;
  masAntigua: { consecutivo: string; fecha: string; dias: number } | null;
}

export interface DatosCorteSemanal {
  fechaCorte: string;
  totalPendiente: number;
  totalVencido: number;
  /** Ordenadas por antigüedad (la transferencia sin legalizar más vieja primero). */
  filas: FilaCorteSemanal[];
}

/** FONDO_UMBRAL: foto del fondo al cruzar el umbral. */
export interface DatosFondoAviso {
  fondoId: number;
  fondo: string;
  ciudad: string;
  titularId: number;
  titular: string;
  monto: number;
  umbralPct: number;
  gastadoNoRepuesto: number;
  disponible: number;
  pctUsado: number;
  semaforo: "OK" | "AVISO" | "AGOTADO";
  /** Gastos aprobados que ya puede incluir en una reposición. */
  aprobadoSinReposicion: number;
}

/** REPOSICION_*: foto de la reposición. */
export interface DatosReposicionAviso {
  reposicionId: number;
  consecutivo: string; // RP-2026-001
  estado: "SOLICITADA" | "APROBADA" | "PAGADA" | "RECHAZADA" | "ANULADA";
  fondoId: number;
  fondo: string;
  ciudad: string;
  esPrincipal: boolean;
  titularId: number;
  titular: string;
  total: number;
  nSoportes: number;
  solicitadaPor: string | null;
  observacion: string | null;
  /** RECHAZADA. */
  motivo?: string;
  /** PAGADA. */
  pago?: { fecha: string; valor: number; referencia: string | null; origen: "CUENTA_BANCARIA" | "TARJETA_MADRE" };
  /** Disponible del fondo después del evento (PAGADA: vuelve al monto si no hay más gastos). */
  disponibleFondo: number;
}

export type DatosAviso = DatosTransferenciaAviso | DatosSoporteAviso | DatosCorteSemanal | DatosFondoAviso | DatosReposicionAviso;

export interface UnidadAviso {
  clave: string;
  tipo: TipoAviso;
  referencia: string;
  fecha: string;
  grupo: string;
  titularId: number | null;
  datos: DatosAviso;
}

export function claveAviso(tipo: TipoAviso, referencia: string, fecha: string): string {
  return `${tipo}:${referencia}:${fecha}`;
}

/** 0 = domingo … 1 = lunes … 6 = sábado, para una fecha "AAAA-MM-DD". */
export function diaSemana(fecha: string): number {
  const [a, m, d] = fecha.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}

/** Lunes de la semana (lunes a domingo) de la fecha. */
export function lunesDeSemana(fecha: string): string {
  const dia = diaSemana(fecha);
  return sumarDias(fecha, -((dia + 6) % 7));
}

// ---------------- Avisos de evento ----------------

export function avisoNuevaTransferencia(d: DatosTransferenciaAviso, hoy: string): UnidadAviso {
  const ref = `T${d.transferenciaId}`;
  const clave = claveAviso("NUEVA_TRANSFERENCIA", ref, hoy);
  return { clave, tipo: "NUEVA_TRANSFERENCIA", referencia: ref, fecha: hoy, grupo: clave, titularId: d.titularId, datos: d };
}

/**
 * Clave `SOBRE_TOPE:S<id>:<hoy>:V<versión>`: la versión del soporte (updatedAt en ms) hace que
 * una edición del mismo día genere un aviso nuevo (Gerencia debe volver a verlo).
 */
export function avisoSobreTope(d: DatosSoporteAviso, hoy: string): UnidadAviso {
  const ref = `S${d.soporteId}`;
  const clave = claveAviso("SOBRE_TOPE", ref, `${hoy}:V${d.version ?? 0}`);
  return { clave, tipo: "SOBRE_TOPE", referencia: ref, fecha: hoy, grupo: clave, titularId: d.titularId, datos: d };
}

export function avisoSoporteRechazado(d: DatosSoporteAviso, hoy: string): UnidadAviso {
  const ref = `S${d.soporteId}`;
  const clave = claveAviso("SOPORTE_RECHAZADO", ref, hoy);
  return { clave, tipo: "SOPORTE_RECHAZADO", referencia: ref, fecha: hoy, grupo: clave, titularId: d.titularId, datos: d };
}

/**
 * FONDO_UMBRAL una vez por ciclo del fondo. `ciclo` = nº de reposiciones
 * pagadas; `inicioCiclo` = fecha del último pago (o de creación del fondo).
 * Solo si el semáforo no está en OK.
 */
export function avisoFondoUmbral(d: DatosFondoAviso, ciclo: number, inicioCiclo: string, hoy: string): UnidadAviso | null {
  if (d.semaforo === "OK") return null;
  const ref = `F${d.fondoId}-C${ciclo}`;
  const clave = claveAviso("FONDO_UMBRAL", ref, inicioCiclo);
  return { clave, tipo: "FONDO_UMBRAL", referencia: ref, fecha: hoy, grupo: clave, titularId: d.titularId, datos: d };
}

export type TipoAvisoReposicion = "REPOSICION_SOLICITADA" | "REPOSICION_APROBADA" | "REPOSICION_PAGADA" | "REPOSICION_RECHAZADA";

export function avisoReposicion(tipo: TipoAvisoReposicion, d: DatosReposicionAviso, hoy: string): UnidadAviso {
  const ref = `RP${d.reposicionId}`;
  const clave = claveAviso(tipo, ref, hoy);
  return { clave, tipo, referencia: ref, fecha: hoy, grupo: clave, titularId: d.titularId, datos: d };
}

// ---------------- Avisos programados (cron diario) ----------------

export interface TransferenciaParaAviso {
  id: number;
  consecutivo: string;
  titularId: number;
  titular: string;
  fecha: string;
  valor: number;
  concepto: string;
  estado: EstadoTransferencia;
  fechaVencimiento: string;
  saldoComprometido: number;
}

function datosTransferencia(t: TransferenciaParaAviso, hoy: string): DatosTransferenciaAviso {
  return {
    transferenciaId: t.id, consecutivo: t.consecutivo, titularId: t.titularId, titular: t.titular, fecha: t.fecha,
    valor: t.valor, concepto: t.concepto, fechaVencimiento: t.fechaVencimiento,
    saldoPorLegalizar: Math.max(t.saldoComprometido, 0), diasParaVencer: diasEntre(hoy, t.fechaVencimiento),
  };
}

/**
 * POR_VENCER y VENCIDA que tocan `hoy`, una unidad por transferencia
 * (agrupadas por colaborador en `grupo`). No filtra las ya enviadas: eso lo
 * hace la clave única al guardarlas.
 * - POR_VENCER: Pendiente o Parcial con saldo por legalizar y 1 ≤ días para vencer ≤ 2.
 * - VENCIDA: estado Vencida (ya pasó el plazo con saldo por legalizar) y venció
 *   dentro de los últimos VENTANA_DIAS_VENCIDA días.
 * En revisión y Legalizada nunca avisan (el colaborador ya cubrió todo).
 */
export function avisosDeVencimiento(ts: readonly TransferenciaParaAviso[], hoy: string): UnidadAviso[] {
  const r: UnidadAviso[] = [];
  for (const t of ts) {
    const ref = `T${t.id}`;
    const dias = diasEntre(hoy, t.fechaVencimiento);
    if (t.estado === "VENCIDA") {
      if (-dias > VENTANA_DIAS_VENCIDA) continue; // vencida hace más de la ventana: solo corte semanal
      r.push({
        clave: claveAviso("VENCIDA", ref, t.fechaVencimiento), tipo: "VENCIDA", referencia: ref, fecha: t.fechaVencimiento,
        grupo: `VENCIDA:titular:${t.titularId}`, titularId: t.titularId, datos: datosTransferencia(t, hoy),
      });
    } else if ((t.estado === "PENDIENTE" || t.estado === "PARCIAL") && t.saldoComprometido > 0 && dias >= 1 && dias <= DIAS_AVISO_POR_VENCER) {
      r.push({
        clave: claveAviso("POR_VENCER", ref, t.fechaVencimiento), tipo: "POR_VENCER", referencia: ref, fecha: t.fechaVencimiento,
        grupo: `POR_VENCER:titular:${t.titularId}`, titularId: t.titularId, datos: datosTransferencia(t, hoy),
      });
    }
  }
  return r;
}

/** ¿Toca el corte semanal? Lunes, o martes como recuperación si el lunes no corrió (la clave evita el doble envío). */
export function esDiaDeCorte(hoy: string): boolean {
  const d = diaSemana(hoy);
  return d === 1 || d === 2;
}

/** Corte semanal (una unidad por semana) o null si hoy no toca. */
export function avisoCorteSemanal(filas: readonly FilaCorteSemanal[], hoy: string): UnidadAviso | null {
  if (!esDiaDeCorte(hoy)) return null;
  const lunes = lunesDeSemana(hoy);
  const conSaldo = filas.filter((f) => f.saldoPendiente > 0);
  conSaldo.sort((a, b) => (b.masAntigua?.dias ?? -1) - (a.masAntigua?.dias ?? -1) || b.saldoPendiente - a.saldoPendiente || a.titular.localeCompare(b.titular, "es"));
  const datos: DatosCorteSemanal = {
    fechaCorte: hoy,
    totalPendiente: conSaldo.reduce((s, f) => s + f.saldoPendiente, 0),
    totalVencido: conSaldo.reduce((s, f) => s + f.valorVencido, 0),
    filas: conSaldo,
  };
  const clave = claveAviso("CORTE_SEMANAL", "semana", lunes);
  return { clave, tipo: "CORTE_SEMANAL", referencia: "semana", fecha: lunes, grupo: clave, titularId: null, datos };
}

// ---------------- Destinatarios ----------------

export type Audiencia = "COLABORADOR" | "CONTABILIDAD" | "GERENCIA";

export const AUDIENCIA_AVISO: Record<TipoAviso, { para: Audiencia[]; cc: Audiencia[] }> = {
  NUEVA_TRANSFERENCIA: { para: ["COLABORADOR"], cc: [] },
  POR_VENCER: { para: ["COLABORADOR"], cc: [] },
  VENCIDA: { para: ["COLABORADOR"], cc: ["CONTABILIDAD"] },
  SOBRE_TOPE: { para: ["GERENCIA"], cc: [] },
  SOPORTE_RECHAZADO: { para: ["COLABORADOR"], cc: [] },
  CORTE_SEMANAL: { para: ["CONTABILIDAD", "GERENCIA"], cc: [] },
  FONDO_UMBRAL: { para: ["COLABORADOR"], cc: [] },
  REPOSICION_SOLICITADA: { para: ["CONTABILIDAD"], cc: [] },
  REPOSICION_APROBADA: { para: ["COLABORADOR"], cc: [] },
  REPOSICION_PAGADA: { para: ["COLABORADOR"], cc: [] },
  REPOSICION_RECHAZADA: { para: ["COLABORADOR"], cc: [] },
};

export interface Destinatarios {
  para: string[];
  cc: string[];
  /** Por qué faltó alguien (p. ej. "colaborador sin usuario con correo"). */
  omitidos: string[];
}

/**
 * Arma para/cc según el tipo.
 * - Colaborador = correo del usuario activo vinculado al titular; si no hay,
 *   se omite y queda anotado.
 * - Contabilidad = usuarios con cajamenor.revisar; Gerencia = con cajamenor.aprobar_tope.
 * - Sin repetidos; si "para" queda vacío y hay copia, la copia pasa a "para"
 *   (p. ej. VENCIDA de un titular sin usuario: le llega a Contabilidad).
 * - Si todo queda vacío, el aviso se marca OMITIDO.
 */
export function resolverDestinatarios(
  tipo: TipoAviso,
  correos: { colaborador: string | null; contabilidad: readonly string[]; gerencia: readonly string[] },
): Destinatarios {
  const omitidos: string[] = [];
  const de = (a: Audiencia): string[] => {
    if (a === "COLABORADOR") {
      if (!correos.colaborador) { omitidos.push("colaborador sin usuario activo con correo"); return []; }
      return [correos.colaborador];
    }
    const l = a === "CONTABILIDAD" ? correos.contabilidad : correos.gerencia;
    if (l.length === 0) omitidos.push(`sin usuarios de ${a === "CONTABILIDAD" ? "Contabilidad" : "Gerencia"} con correo`);
    return [...l];
  };
  const norm = (l: string[]) => [...new Set(l.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const aud = AUDIENCIA_AVISO[tipo];
  let para = norm(aud.para.flatMap(de));
  let cc = norm(aud.cc.flatMap(de)).filter((e) => !para.includes(e));
  if (para.length === 0 && cc.length > 0) { para = cc; cc = []; }
  return { para, cc, omitidos };
}

// ---------------- Agrupación para el envío ----------------

export interface FilaAvisoReservada {
  id: number;
  clave: string;
  tipo: TipoAviso;
  referencia: string;
  fecha: string;
  grupo: string;
  titularId: number | null;
  datos: DatosAviso;
}

export interface LoteAviso {
  grupo: string;
  tipo: TipoAviso;
  titularId: number | null;
  ids: number[];
  unidades: FilaAvisoReservada[];
}

/** Agrupa filas reservadas por `grupo` (un correo por grupo), en orden de id. */
export function agruparAvisos(filas: readonly FilaAvisoReservada[]): LoteAviso[] {
  const m = new Map<string, LoteAviso>();
  for (const f of [...filas].sort((a, b) => a.id - b.id)) {
    let l = m.get(f.grupo);
    if (!l) { l = { grupo: f.grupo, tipo: f.tipo, titularId: f.titularId, ids: [], unidades: [] }; m.set(f.grupo, l); }
    l.ids.push(f.id);
    l.unidades.push(f);
  }
  return [...m.values()];
}
