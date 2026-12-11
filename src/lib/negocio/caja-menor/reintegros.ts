// ==========================================================
// Caja menor Bink — reintegros del sobrante a la tarjeta madre.
// - El titular registra los suyos (titular de sesión).
// - Contabilidad (cajamenor.gestionar) registra para cualquier titular,
//   concilia contra el extracto y puede eliminar uno NO conciliado.
// Cuentan de inmediato en ambos saldos; no pueden dejar el comprometido < 0.
// ==========================================================
import "server-only";
import type { UsuarioConRol } from "@/lib/auth/session";
import { auditar } from "@/lib/audit/log";
import { puede } from "@/lib/rbac/authorize";
import { cargarTransferencias, conBloqueo, exigir, exigirTitular } from "./acceso";
import { ErrorCajaMenor, motivoSchema, parsear, reintegroSchema, validarNoFutura, validarReintegro, type ReintegroInput } from "./reglas";
import { fechaDb, hoyBogota } from "./saldos";
import type { ArchivoValidado } from "./archivos";

/**
 * Registra un reintegro abonado a una transferencia del mismo titular.
 * - Si `input.titularId` viene, exige cajamenor.gestionar (Contabilidad).
 * - Si no, el titular es el del usuario de sesión.
 * `archivo` = captura del pago a la tarjeta madre (opcional).
 */
export async function registrarReintegro(
  usuario: UsuarioConRol,
  input: ReintegroInput,
  archivo: ArchivoValidado | null = null,
  ip?: string | null,
): Promise<{ reintegroId: number }> {
  const d = parsear(reintegroSchema, input);
  validarNoFutura(d.fecha, hoyBogota(), "La fecha del reintegro");
  const porGestion = d.titularId != null;
  if (porGestion) await exigir(usuario, "cajamenor.gestionar");

  const r = await conBloqueo(async (tx) => {
    const titularId = porGestion ? d.titularId! : (await exigirTitular(usuario, tx)).id;
    const [t] = await cargarTransferencias({ id: d.transferenciaId, titularId }, { db: tx });
    if (!t) throw new ErrorCajaMenor("La transferencia no existe o no es de este titular.");
    validarReintegro(d.valor, t.saldos.comprometido);
    const re = await tx.reintegroCajaMenor.create({
      data: {
        titularId, transferenciaId: t.id, fecha: fechaDb(d.fecha), valor: d.valor,
        referencia: d.referencia ?? null, registradoPorId: usuario.id,
      },
    });
    if (archivo) await tx.archivoCajaMenor.create({ data: { reintegroId: re.id, ...archivo, subidoPorId: usuario.id } });
    return { reintegroId: re.id, consecutivo: t.consecutivo, titularId };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.reintegro.crear", entidad: "ReintegroCajaMenor", entidadId: r.reintegroId, ip,
    valorNuevo: { ...d, titularId: r.titularId, transferencia: r.consecutivo, comprobante: !!archivo },
  });
  return { reintegroId: r.reintegroId };
}

/** Marca o desmarca un reintegro como conciliado con el extracto (Contabilidad). */
export async function conciliarReintegro(
  usuario: UsuarioConRol,
  reintegroId: number,
  conciliado: boolean,
  ip?: string | null,
): Promise<void> {
  await exigir(usuario, "cajamenor.gestionar");
  const antes = await conBloqueo(async (tx) => {
    const re = await tx.reintegroCajaMenor.findUnique({ where: { id: reintegroId }, select: { conciliado: true } });
    if (!re) throw new ErrorCajaMenor("El reintegro no existe.");
    await tx.reintegroCajaMenor.update({
      where: { id: reintegroId },
      data: conciliado
        ? { conciliado: true, conciliadoPorId: usuario.id, conciliadoEn: new Date() }
        : { conciliado: false, conciliadoPorId: null, conciliadoEn: null },
    });
    return re.conciliado;
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.reintegro.conciliar", entidad: "ReintegroCajaMenor", entidadId: reintegroId, ip,
    valorAnterior: { conciliado: antes }, valorNuevo: { conciliado },
  });
}

/**
 * Contabilidad elimina un reintegro registrado por error (no conciliado).
 * Quitarlo solo sube el saldo de la transferencia, así que nunca lo deja negativo.
 */
export async function eliminarReintegro(
  usuario: UsuarioConRol,
  reintegroId: number,
  motivo: string,
  ip?: string | null,
): Promise<void> {
  await exigir(usuario, "cajamenor.gestionar");
  const m = parsear(motivoSchema, motivo);
  const antes = await conBloqueo(async (tx) => {
    const re = await tx.reintegroCajaMenor.findUnique({ where: { id: reintegroId } });
    if (!re) throw new ErrorCajaMenor("El reintegro no existe.");
    if (re.conciliado) throw new ErrorCajaMenor("El reintegro ya está conciliado: desmárquelo antes de eliminarlo.");
    await tx.reintegroCajaMenor.delete({ where: { id: reintegroId } });
    return { titularId: re.titularId, transferenciaId: re.transferenciaId, fecha: re.fecha, valor: re.valor, referencia: re.referencia };
  });
  await auditar({
    usuarioId: usuario.id, accion: "cajamenor.reintegro.eliminar", entidad: "ReintegroCajaMenor", entidadId: reintegroId, ip,
    valorAnterior: antes, valorNuevo: { motivo: m },
  });
}

/** ¿El usuario puede registrar reintegros para otros titulares? (para la pantalla). */
export async function puedeRegistrarParaOtros(usuario: UsuarioConRol): Promise<boolean> {
  return puede(usuario, "cajamenor.gestionar");
}
