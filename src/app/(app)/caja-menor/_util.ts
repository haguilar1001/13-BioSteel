import "server-only";
import { redirect } from "next/navigation";
import { requireUsuario, destinoInicial } from "@/server/auth-context";
import { accesoCajaMenor, type AccesoCajaMenor } from "@/lib/negocio/caja-menor";
import type { UsuarioConRol } from "@/lib/auth/session";

/**
 * Guarda de las páginas de caja menor. NO usa requirePermiso: el rol "Colaborador – Caja menor"
 * no tiene dashboard y requirePermiso lo mandaría a un bucle de redirección.
 * - Sin ningún acceso al módulo → página de inicio del usuario (destinoInicial).
 * - Con acceso al módulo pero no a esta pantalla → /caja-menor (que nunca redirige: es la raíz).
 */
export async function paginaCM(permitido?: (a: AccesoCajaMenor) => boolean): Promise<{ u: UsuarioConRol; a: AccesoCajaMenor }> {
  const u = await requireUsuario();
  const a = await accesoCajaMenor(u);
  if (!a.alguno) redirect(await destinoInicial(u));
  if (permitido && !permitido(a)) redirect("/caja-menor");
  return { u, a };
}

/** Entero positivo de un parámetro de URL o undefined. */
export function enteroUrl(v: string | undefined): number | undefined {
  return v && /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : undefined;
}
