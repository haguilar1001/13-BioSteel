import "server-only";
import { redirect } from "next/navigation";
import { requireUsuario, destinoInicial } from "@/server/auth-context";
import { accesoCajaMenor, esResponsableDeFondo, type AccesoCajaMenor } from "@/lib/negocio/caja-menor";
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

/** ¿Ve los fondos y reposiciones de todos? (ver, gestionar, revisar o aprobar tope; igual que la capa de negocio). */
export const veTodosFondos = (a: AccesoCajaMenor): boolean => a.ver || a.gestionar || a.revisar || a.aprobarTope;

/**
 * Guarda de las pantallas de fondos y reposiciones: quien ve todo, o la responsable de algún fondo.
 * Devuelve además si es responsable (para mostrar sus acciones).
 */
export async function paginaFondos(): Promise<{ u: UsuarioConRol; a: AccesoCajaMenor; responsable: boolean }> {
  const { u, a } = await paginaCM();
  const responsable = await esResponsableDeFondo(u);
  if (!veTodosFondos(a) && !responsable) redirect("/caja-menor");
  return { u, a, responsable };
}
