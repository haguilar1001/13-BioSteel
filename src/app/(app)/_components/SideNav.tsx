"use client";
// ==========================================================
// Barra lateral de la app (estilo Ranch Texas, con la marca de BioSteel).
//  · Escritorio (lg+): fija a la izquierda. Se puede COLAPSAR a solo iconos
//    (queda en la cookie `menu_colapsado`, así no "salta" al recargar).
//  · Celular/tablet: barra superior con el logo y ☰, que abre la misma barra
//    como cajón.
// Menú por NIVELES (sin acordeón ni scroll): primero se ven solo los grupos;
// al tocar uno, esa lista se esconde y aparecen sus opciones, con "‹ Menú"
// para volver. Al entrar a una página, el menú muestra de una vez el grupo
// al que pertenece. Un grupo con una sola opción es un enlace directo.
// Los datos salen de construirMenu (catálogo + personalización de BD +
// permisos): aquí solo se dibujan.
// ==========================================================
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { logoutAction } from "../../login/actions";
import { ConfigMenu } from "./ConfigMenu";
import type { Grupo, ItemNav } from "./GroupNav";

const COOKIE = "menu_colapsado";

function itemActivo(it: ItemNav, pathname: string): boolean {
  const bases = [it.href, ...(it.match ?? [])];
  return bases.some((b) => pathname === b || pathname.startsWith(b + "/"));
}

function grupoActivo(grupos: Grupo[], pathname: string): string | null {
  let best: { id: string; len: number } | undefined;
  for (const g of grupos) {
    for (const it of g.items) {
      for (const b of [it.href, ...(it.match ?? [])]) {
        if (pathname === b || pathname.startsWith(b + "/")) {
          if (!best || b.length > best.len) best = { id: g.id, len: b.length };
        }
      }
    }
  }
  return best?.id ?? null;
}

/** Parte los ítems en subgrupos (por `seccion`) conservando el orden. */
function porSeccion(items: ItemNav[]): { seccion?: string; items: ItemNav[] }[] {
  const out: { seccion?: string; items: ItemNav[] }[] = [];
  for (const it of items) {
    const ultima = out[out.length - 1];
    if (ultima && ultima.seccion === it.seccion) ultima.items.push(it);
    else out.push({ seccion: it.seccion, items: [it] });
  }
  return out;
}

/** Un grupo con una sola opción sin sección se muestra como enlace directo. */
function enlaceDirecto(g: Grupo): ItemNav | null {
  return g.items.length === 1 && !g.items[0]!.seccion ? g.items[0]! : null;
}

export function SideNav({
  grupos,
  usuario,
  iniciales,
  verNotificaciones,
  colapsadoInicial,
  children,
}: {
  grupos: Grupo[];
  usuario: { nombre: string; rol: string };
  iniciales: string;
  verNotificaciones: boolean;
  colapsadoInicial: boolean;
  children: ReactNode;
}) {
  const path = usePathname();
  const gActivo = useMemo(() => grupoActivo(grupos, path), [grupos, path]);

  const [colapsado, setColapsado] = useState(colapsadoInicial);
  const [cajon, setCajon] = useState(false); // menú abierto en celular
  // Grupo cuyas opciones se están viendo (null = lista de grupos). Solo los que
  // NO son enlace directo pueden "abrirse".
  const conOpciones = (id: string | null) => {
    if (!id) return null;
    const g = grupos.find((x) => x.id === id);
    return g && !enlaceDirecto(g) ? id : null;
  };
  const [vista, setVista] = useState<string | null>(() => conOpciones(gActivo));
  const [direccion, setDireccion] = useState<"der" | "izq">("der");

  // Al navegar: se cierra el cajón y el menú muestra el grupo de la página nueva.
  useEffect(() => {
    setCajon(false);
    setVista(conOpciones(gActivo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, gActivo]);

  // Escape cierra el cajón; con el cajón abierto no se desplaza el fondo.
  useEffect(() => {
    if (!cajon) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setCajon(false);
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
    };
  }, [cajon]);

  function alternarColapso() {
    const nuevo = !colapsado;
    setColapsado(nuevo);
    document.cookie = `${COOKIE}=${nuevo ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }

  function entrar(id: string) {
    if (colapsado) alternarColapso(); // colapsada: tocar un icono la expande y entra
    setDireccion("der");
    setVista(id);
  }
  function volver() {
    setDireccion("izq");
    setVista(null);
  }

  const contenido = (modoCajon: boolean) => {
    const angosto = colapsado && !modoCajon;
    const actual = !angosto && vista ? grupos.find((g) => g.id === vista) : undefined;
    return (
      <div className="side-inner">
        {/* Encabezado: logo + colapsar (o cerrar en el cajón) */}
        <div className={`side-head${angosto ? " angosto" : ""}`}>
          {!angosto && (
            <Link href="/dashboard" className="side-logo" aria-label="Inicio">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/BIOSTEEL.png" alt="BioSteel de Colombia S.A.S" />
            </Link>
          )}
          {modoCajon ? (
            <button onClick={() => setCajon(false)} aria-label="Cerrar menú" className="side-x">✕</button>
          ) : (
            <button
              onClick={alternarColapso}
              aria-label={colapsado ? "Expandir menú" : "Colapsar menú"}
              title={colapsado ? "Expandir menú" : "Colapsar menú"}
              className="side-colapsar"
            >
              {colapsado ? "»" : "«"}
            </button>
          )}
        </div>

        <nav className="side-nav" aria-label="Menú principal">
          {actual ? (
            /* ---------------- NIVEL 2: opciones del grupo elegido */
            <div key={`g-${actual.id}`} className={direccion === "der" ? "menu-entra-der" : "menu-entra-izq"}>
              <button onClick={volver} className="side-volver">
                <span aria-hidden>‹</span> Menú
              </button>
              <div className="side-grupo-cab">
                {actual.icon && <span className="side-ico" aria-hidden>{actual.icon}</span>}
                <span className="side-grupo-nom">{actual.label}</span>
              </div>
              {porSeccion(actual.items).map((sec, i) => (
                <div key={sec.seccion ?? `s-${i}`} className={i > 0 ? "side-sub" : undefined}>
                  {sec.seccion && <p className="side-sub-tit">{sec.seccion}</p>}
                  {sec.items.map((it) => {
                    const aqui = itemActivo(it, path);
                    return (
                      <Link key={it.href} href={it.href} aria-current={aqui ? "page" : undefined} className={`side-link${aqui ? " on" : ""}`}>
                        <span className="side-link-tx">{it.label}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            /* ---------------- NIVEL 1: solo los grupos */
            <div key="grupos" className={angosto ? undefined : direccion === "izq" ? "menu-entra-izq" : undefined}>
              {grupos.map((g) => {
                const esActivo = gActivo === g.id;
                const directo = enlaceDirecto(g);
                const clase = `side-item${esActivo ? " on" : ""}${angosto ? " angosto" : ""}`;
                const cuerpo = (
                  <>
                    <span className="side-ico" aria-hidden>{g.icon ?? "•"}</span>
                    {!angosto && (
                      <>
                        <span className="side-item-nom">{g.label}</span>
                        {!directo && <span className="side-chev" aria-hidden>›</span>}
                      </>
                    )}
                  </>
                );
                return directo ? (
                  <Link key={g.id} href={directo.href} title={angosto ? g.label : undefined} className={clase}>{cuerpo}</Link>
                ) : (
                  <button key={g.id} onClick={() => entrar(g.id)} title={angosto ? g.label : undefined} className={clase}>{cuerpo}</button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Pie: quién eres + configuración + salir */}
        <div className={`side-foot${angosto ? " angosto" : ""}`}>
          <div className="side-user" title={usuario.rol}>
            <span className="side-avatar" aria-hidden>{iniciales}</span>
            {!angosto && (
              <span className="side-user-tx">
                <span className="side-user-nom">{usuario.nombre}</span>
                <span className="side-user-rol">{usuario.rol}</span>
              </span>
            )}
          </div>
          <div className="side-acciones">
            <ConfigMenu verNotificaciones={verNotificaciones} />
            <form action={logoutAction} style={{ margin: 0 }}>
              <button type="submit" className="icon-btn" title="Salir" aria-label="Salir">🚪</button>
            </form>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* ESCRITORIO: barra fija a la izquierda */}
      <aside className={`sidebar${colapsado ? " colapsado" : ""}`}>{contenido(false)}</aside>

      {/* CELULAR: barra superior + cajón */}
      <header className="topbar-mobile">
        <Link href="/dashboard" className="side-logo" aria-label="Inicio">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/BIOSTEEL.png" alt="BioSteel de Colombia S.A.S" />
        </Link>
        <button onClick={() => setCajon(true)} aria-label="Abrir menú" className="topbar-burger">☰</button>
      </header>

      {cajon && (
        <div className="drawer-overlay" role="dialog" aria-modal="true">
          <div className="drawer-fondo" onClick={() => setCajon(false)} />
          <aside className="drawer">{contenido(true)}</aside>
        </div>
      )}

      {/* CONTENIDO */}
      <div className={`app-main${colapsado ? " colapsado" : ""}`}>{children}</div>
    </>
  );
}
