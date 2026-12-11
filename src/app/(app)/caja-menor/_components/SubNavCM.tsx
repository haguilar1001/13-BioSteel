"use client";
// Pestañas de caja menor: igual que SubNav, pero la pestaña también se marca activa en sus subrutas
// (y en las rutas "alias" que le pasa el layout, p. ej. /caja-menor/colaborador/* → Tablero).
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface ItemSubCM {
  href: string;
  label: string;
  /** Prefijos de ruta extra que activan esta pestaña. */
  alias?: string[];
  /** Solo activa con la ruta exacta (la raíz /caja-menor). */
  exacto?: boolean;
}

const coincide = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`);

export function SubNavCM({ items }: { items: ItemSubCM[] }) {
  const pathname = usePathname();
  return (
    <div className="subnav">
      {items.map((it) => {
        const activo = it.exacto ? pathname === it.href || (it.alias ?? []).some((a) => coincide(pathname, a)) : coincide(pathname, it.href) || (it.alias ?? []).some((a) => coincide(pathname, a));
        return (
          <Link key={it.href} href={it.href} className={activo ? "active" : undefined} aria-current={activo ? "page" : undefined}>
            {it.label}
          </Link>
        );
      })}
    </div>
  );
}
