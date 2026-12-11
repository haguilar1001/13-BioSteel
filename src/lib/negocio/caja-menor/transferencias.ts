// ==========================================================
// Caja menor Bink — transferencias (anticipos) y saldo inicial.
// Requiere cajamenor.gestionar (Contabilidad). Sin tope de valor.
// Consecutivo CM-AAAA-NNNN bajo pg_advisory_xact_lock; las transferencias no
// se borran (así el consecutivo nunca salta ni se reutiliza).
// Fase 2: una transferencia nueva (no saldo inicial) encola el aviso
// NUEVA_TRANSFERENCIA al colaborador, salvo que quien registra sea el mismo
// titular (gastos directos de la tarjeta madre).
// ==========================================================
import "server-only";
import { prisma } from "@/lib/db";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { conBloqueo, exigir, cargarTransferencias, type Tx } from "./acceso";
import { ErrorCajaMenor, parsear, saldoInicialSchema, transferenciaSchema, validarMismoAnio, validarNoFutura,
  type OrigenTransferencia, type SaldoInicialInput, type TransferenciaInput } from "./reglas";
import { fechaDb, hoyBogota, siguienteConsecutivo } from "./saldos";
import type { ArchivoValidado } from "./archivos";
import { avisoNuevaTransferencia } from "./avisos-reglas";
import { datosTransferenciaAviso, encolarAviso } from "./avisos";

export interface ResultadoTransferencia {
  transferenciaId: number;
  consecutivo: string;
  /** Avisos que no bloquean (p. ej. posible duplicado). */
  avisos: string[];
}

async function nuevoConsecutivo(tx: Tx, anio: number): Promise<string> {
  const existentes = await tx.transferenciaCajaMenor.findMany({
    where: { consecutivo: { startsWith: `CM-${anio}-` } },
    select: { consecutivo: true },
  });
  return siguienteConsecutivo(anio, existentes.map((e) => e.consecutivo));
}

async function crear(
  usuario: UsuarioConRol,
  datos: { titularId: number; fecha: string; valor: number; refBink?: string; concepto: string },
  origen: OrigenTransferencia,
  archivo: ArchivoValidado | null,
  ip?: string | null,
): Promise<ResultadoTransferencia> {
  validarNoFutura(datos.fecha, hoyBogota(), "La fecha de la transferencia");
  const r = await conBloqueo(async (tx) => {
    const titular = await tx.titularCajaMenor.findUnique({ where: { id: datos.titularId } });
    if (!titular) throw new ErrorCajaMenor("El titular no existe.");
    if (!titular.activo) throw new ErrorCajaMenor("El titular está inactivo: actívelo antes de registrarle transferencias.");
    if (origen === "SALDO_INICIAL") {
      const ya = await tx.transferenciaCajaMenor.count({ where: { titularId: titular.id, origen: "SALDO_INICIAL" } });
      if (ya > 0) throw new ErrorCajaMenor(`${titular.nombre} ya tiene saldo inicial registrado.`);
    }
    const avisos: string[] = [];
    const repetida = await tx.transferenciaCajaMenor.findFirst({
      where: { titularId: titular.id, fecha: fechaDb(datos.fecha), valor: datos.valor },
      select: { consecutivo: true },
    });
    if (repetida) avisos.push(`Posible duplicado: ya existe ${repetida.consecutivo} con la misma fecha y valor para ${titular.nombre}.`);

    const consecutivo = await nuevoConsecutivo(tx, Number(datos.fecha.slice(0, 4)));
    const t = await tx.transferenciaCajaMenor.create({
      data: {
        consecutivo,
        titularId: titular.id,
        fecha: fechaDb(datos.fecha),
        valor: datos.valor,
        refBink: datos.refBink ?? null,
        concepto: datos.concepto,
        origen,
        registradoPorId: usuario.id,
      },
    });
    if (archivo) {
      await tx.archivoCajaMenor.create({ data: { transferenciaId: t.id, ...archivo, subidoPorId: usuario.id } });
    }
    if (origen !== "SALDO_INICIAL" && titular.usuarioId !== usuario.id) {
      const hoy = hoyBogota();
      await encolarAviso(tx, avisoNuevaTransferencia(await datosTransferenciaAviso(tx, t.id, hoy), hoy));
    }
    return { transferenciaId: t.id, consecutivo, avisos, titularNombre: titular.nombre };
  });
  await auditar({
    usuarioId: usuario.id, accion: origen === "SALDO_INICIAL" ? "cajamenor.saldo_inicial" : "cajamenor.transferencia.crear",
    entidad: "TransferenciaCajaMenor", entidadId: r.transferenciaId, ip,
    valorNuevo: { consecutivo: r.consecutivo, titular: r.titularNombre, ...datos, origen, comprobante: !!archivo },
  });
  return { transferenciaId: r.transferenciaId, consecutivo: r.consecutivo, avisos: r.avisos };
}

/**
 * Registra una transferencia manual (Contabilidad). Comprobante opcional.
 * Devuelve avisos de posible duplicado (mismo titular, fecha y valor) sin bloquear.
 */
export async function registrarTransferencia(
  usuario: UsuarioConRol,
  input: TransferenciaInput,
  archivo: ArchivoValidado | null = null,
  ip?: string | null,
): Promise<ResultadoTransferencia> {
  await exigir(usuario, "cajamenor.gestionar");
  const d = parsear(transferenciaSchema, input);
  return crear(usuario, d, "MANUAL", archivo, ip);
}

/**
 * Saldo inicial de un titular al corte (por defecto 2026-10-31): se guarda
 * como una transferencia con origen SALDO_INICIAL. Una sola por titular.
 */
export async function registrarSaldoInicial(
  usuario: UsuarioConRol,
  input: SaldoInicialInput,
  ip?: string | null,
): Promise<ResultadoTransferencia> {
  await exigir(usuario, "cajamenor.gestionar");
  const d = parsear(saldoInicialSchema, input);
  return crear(usuario, d, "SALDO_INICIAL", null, ip);
}

/**
 * Corrige una transferencia (Contabilidad). El nuevo valor no puede quedar por
 * debajo de lo ya cubierto (soportes vigentes + reintegros). El titular solo
 * cambia si la transferencia no tiene movimientos. El consecutivo no cambia.
 * `archivo`: undefined = conservar; ArchivoValidado = reemplazar.
 */
export async function editarTransferencia(
  usuario: UsuarioConRol,
  transferenciaId: number,
  input: TransferenciaInput,
  archivo?: ArchivoValidado,
  ip?: string | null,
): Promise<void> {
  await exigir(usuario, "cajamenor.gestionar");
  const d = parsear(transferenciaSchema, input);
  validarNoFutura(d.fecha, hoyBogota(), "La fecha de la transferencia");
  const antes = await conBloqueo(async (tx) => {
    const [v] = await cargarTransferencias({ id: transferenciaId }, { db: tx });
    if (!v) throw new ErrorCajaMenor("La transferencia no existe.");
    // El consecutivo CM-AAAA-NNNN no cambia: la fecha no puede pasar a otro año.
    validarMismoAnio(d.fecha, v.fecha, v.consecutivo);
    const cubierto = v.saldos.enRevision + v.saldos.aprobado + v.saldos.reintegrado;
    if (d.valor < cubierto) {
      throw new ErrorCajaMenor(`El valor no puede ser menor que lo ya legalizado o reintegrado ($${cubierto.toLocaleString("es-CO")}).`);
    }
    if (d.titularId !== v.titularId) {
      // Cualquier aplicación (incluso rechazada) o reintegro ata la transferencia a su titular.
      const movs = await tx.aplicacionSoporteCajaMenor.count({ where: { transferenciaId } })
        + await tx.reintegroCajaMenor.count({ where: { transferenciaId } });
      if (movs > 0) throw new ErrorCajaMenor("No se puede cambiar el titular de una transferencia con movimientos.");
      const nuevo = await tx.titularCajaMenor.findUnique({ where: { id: d.titularId } });
      if (!nuevo?.activo) throw new ErrorCajaMenor("El titular nuevo no existe o está inactivo.");
    }
    await tx.transferenciaCajaMenor.update({
      where: { id: transferenciaId },
      data: { titularId: d.titularId, fecha: fechaDb(d.fecha), valor: d.valor, refBink: d.refBink ?? null, concepto: d.concepto },
    });
    if (archivo) {
      await tx.archivoCajaMenor.deleteMany({ where: { transferenciaId } });
      await tx.archivoCajaMenor.create({ data: { transferenciaId, ...archivo, subidoPorId: usuario.id } });
    }
    return { titularId: v.titularId, fecha: v.fecha, valor: v.valor, refBink: v.refBink, concepto: v.concepto };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.transferencia.editar", entidad: "TransferenciaCajaMenor", entidadId: transferenciaId, ip,
    valorAnterior: antes, valorNuevo: { ...d, comprobanteReemplazado: !!archivo },
  });
}

/** Lista de titulares activos para el selector de "registrar transferencia". */
export async function titularesActivos() {
  return prisma.titularCajaMenor.findMany({ where: { activo: true }, select: { id: true, nombre: true, esTarjetaMadre: true }, orderBy: { nombre: "asc" } });
}
