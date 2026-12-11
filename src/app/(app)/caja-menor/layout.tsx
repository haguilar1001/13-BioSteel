// Módulo Caja menor Bink: encabezado y pestañas según lo que el usuario puede hacer.
// No usa requirePermiso (ver _util.ts): el colaborador no tiene dashboard.
import { redirect } from "next/navigation";
import { accesoCajaMenor, esResponsableDeFondo } from "@/lib/negocio/caja-menor";
import { destinoInicial, requireUsuario } from "@/server/auth-context";
import { SubNavCM, type ItemSubCM } from "./_components/SubNavCM";

export default async function CajaMenorLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUsuario();
  const [a, responsableFondo] = await Promise.all([accesoCajaMenor(u), esResponsableDeFondo(u)]);
  if (!a.alguno) redirect(await destinoInicial(u));

  // Las subrutas marcan su pestaña: la transferencia y el colaborador cuelgan del Tablero para quien ve todo,
  // y de "Mi caja menor" para el colaborador (que además legaliza y reintegra desde ahí).
  const items: ItemSubCM[] = [];
  if (a.propia) items.push({ href: "/caja-menor", label: "Mi caja menor", exacto: true, alias: ["/caja-menor/legalizar", "/caja-menor/recibo", "/caja-menor/reintegro", ...(a.ver ? [] : ["/caja-menor/transferencia"])] });
  items.push({ href: "/caja-menor/recibos", label: "Recibos" });
  if (a.ver) items.push({ href: "/caja-menor/tablero", label: "Tablero", alias: ["/caja-menor/colaborador", "/caja-menor/transferencia"] });
  if (a.revisar || a.aprobarTope) items.push({ href: "/caja-menor/revision", label: "Revisión" });
  // Fondos fijos y reposiciones: quien ve todo o la responsable de algún fondo (la capa de negocio filtra).
  if (a.ver || a.gestionar || a.revisar || a.aprobarTope || responsableFondo) {
    items.push({ href: "/caja-menor/fondos", label: "Fondos" });
    items.push({ href: "/caja-menor/reposiciones", label: "Reposiciones" });
  }
  // Relaciones: la capa de negocio exige revisar o ver (Contabilidad crea; Gerencia consulta).
  if (a.revisar || a.ver) items.push({ href: "/caja-menor/relaciones", label: "Relaciones" });
  if (a.ver) items.push({ href: "/caja-menor/reportes", label: "Reportes" });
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
      {items.length > 1 && <SubNavCM items={items} />}
      {children}
    </>
  );
}
