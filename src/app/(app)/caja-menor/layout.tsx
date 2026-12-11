// Módulo Caja menor Bink: encabezado y pestañas según lo que el usuario puede hacer.
// No usa requirePermiso (ver _util.ts): el colaborador no tiene dashboard.
import { redirect } from "next/navigation";
import { accesoCajaMenor } from "@/lib/negocio/caja-menor";
import { destinoInicial, requireUsuario } from "@/server/auth-context";
import { SubNav, type ItemSub } from "../_components/SubNav";

export default async function CajaMenorLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUsuario();
  const a = await accesoCajaMenor(u);
  if (!a.alguno) redirect(await destinoInicial(u));

  const items: ItemSub[] = [];
  if (a.propia) items.push({ href: "/caja-menor", label: "Mi caja menor" });
  if (a.ver) items.push({ href: "/caja-menor/tablero", label: "Tablero" });
  if (a.revisar || a.aprobarTope) items.push({ href: "/caja-menor/revision", label: "Revisión" });
  if (a.gestionar) items.push({ href: "/caja-menor/registro", label: "Registro" });
  if (a.configurar) items.push({ href: "/caja-menor/configuracion", label: "Configuración" });

  return (
    <>
      <div className="page-head" style={{ marginBottom: 8 }}>
        <div>
          <div className="eyebrow">Tesorería</div>
          <h1>Caja menor</h1>
        </div>
      </div>
      {items.length > 1 && <SubNav items={items} />}
      {children}
    </>
  );
}
