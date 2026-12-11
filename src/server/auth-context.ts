// ==========================================================
// Helpers de contexto para páginas y acciones protegidas.
// requireUsuario() y requirePermiso() redirigen si no hay acceso.
// ==========================================================
import "server-only";
import { redirect } from "next/navigation";
import { getUsuarioActual } from "@/lib/auth/current-user";
import { exigirPermiso, puede } from "@/lib/rbac/authorize";
import type { UsuarioConRol } from "@/lib/auth/session";
import type { PermisoClave } from "@/lib/rbac/permissions";
import { accesoCajaMenor } from "@/lib/negocio/caja-menor/acceso";

/** Exige sesión activa; si no, redirige a /login. */
export async function requireUsuario(): Promise<UsuarioConRol> {
  const usuario = await getUsuarioActual();
  if (!usuario) redirect("/login");
  return usuario;
}

/**
 * Página de inicio del usuario según lo que puede ver (ruta interna fija,
 * nunca tomada de la petición):
 * - con dashboard.view → /dashboard
 * - si no, con acceso a caja menor (titular o permisos cajamenor.*) → /caja-menor
 * - si no → /cambiar-clave (página que solo exige sesión)
 * Evita el bucle /dashboard → /dashboard?denegado=1 de un rol sin dashboard.
 */
export async function destinoInicial(usuario: UsuarioConRol): Promise<string> {
  if (await puede(usuario, "dashboard.view")) return "/dashboard";
  if ((await accesoCajaMenor(usuario)).alguno) return "/caja-menor";
  return "/cambiar-clave";
}

/** Exige sesión + permiso; si no, redirige. Devuelve usuario y alcance. */
export async function requirePermiso(permiso: PermisoClave) {
  const usuario = await requireUsuario();
  let alcance;
  try {
    alcance = await exigirPermiso(usuario, permiso);
  } catch {
    redirect(`${await destinoInicial(usuario)}?denegado=1`);
  }
  return { usuario, alcance };
}
