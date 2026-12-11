import { redirect } from "next/navigation";
import { getUsuarioActual } from "@/lib/auth/current-user";
import { destinoInicial } from "@/server/auth-context";

// Raíz: lleva a la página de inicio según el rol (sin sesión, /dashboard → login).
export default async function Home() {
  const usuario = await getUsuarioActual();
  redirect(usuario ? await destinoInicial(usuario) : "/dashboard");
}
