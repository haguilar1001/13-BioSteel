// ==========================================================
// Shell de la aplicación autenticada.
// - Exige sesión (requireUsuario redirige a /login si no hay).
// - La navegación se filtra por permisos (deny-by-default): cada
//   módulo solo aparece si el rol tiene el permiso correspondiente.
//
// La navegación es una BARRA LATERAL (ver SideNav): grupos a la izquierda,
// colapsable a solo iconos (se recuerda en la cookie `menu_colapsado`) y, en
// celular, un cajón que se abre con ☰. El logo, quién eres, la configuración
// y "salir" viven dentro de la propia barra.
// ==========================================================
import { cookies } from "next/headers";
import { requireUsuario } from "@/server/auth-context";
import { puede } from "@/lib/rbac/authorize";
import { SideNav } from "./_components/SideNav";
import { EnhanceTablas } from "./_components/EnhanceTablas";
import { construirMenu } from "./_menu";

function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const usuario = await requireUsuario();

  // Menú efectivo: catálogo del código + personalización de BD + permisos.
  const grupos = await construirMenu(usuario);
  const verNotificaciones = await puede(usuario, "cxp.view");
  const colapsadoInicial = (await cookies()).get("menu_colapsado")?.value === "1";

  return (
    <>
      <SideNav
        grupos={grupos}
        usuario={{ nombre: usuario.nombre, rol: usuario.rol.nombre }}
        iniciales={iniciales(usuario.nombre)}
        verNotificaciones={verNotificaciones}
        colapsadoInicial={colapsadoInicial}
      >
        <main className="wrap">{children}</main>
      </SideNav>
      <EnhanceTablas />
    </>
  );
}
