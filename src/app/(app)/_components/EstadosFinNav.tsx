// Sub-navegación de Estados Financieros (PyG ↔ Balance). Se muestra arriba
// de las dos páginas para moverse entre los dos estados.
import { SubNav } from "./SubNav";

export function EstadosFinNav() {
  return (
    <SubNav
      items={[
        { href: "/balance", label: "📊 Balance" },
        { href: "/pyg", label: "📄 PyG" },
      ]}
    />
  );
}
