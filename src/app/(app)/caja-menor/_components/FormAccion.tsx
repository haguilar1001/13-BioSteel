"use client";
// Formulario genérico para las server actions de caja menor: muestra el error o el
// mensaje de éxito y NO borra los campos cuando hay error (React 19 resetea los
// formularios con `action=`; aquí se envía a mano para conservarlos).
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import type { EstadoAccion } from "../tipos";

interface Props {
  action: (prev: EstadoAccion, fd: FormData) => Promise<EstadoAccion>;
  children: ReactNode;
  /** Texto del botón de envío. */
  etiqueta: string;
  className?: string;
  style?: React.CSSProperties;
  /** Botón rojo (acciones destructivas). */
  peligro?: boolean;
  /** Pide confirmación antes de enviar. */
  confirmar?: string;
  /** Vacía el formulario tras un envío exitoso. */
  limpiar?: boolean;
  /** Botón pequeño en línea (acciones dentro de tablas y tarjetas). */
  compacto?: boolean;
}

export function FormAccion({ action, children, etiqueta, className, style, peligro, confirmar, limpiar, compacto }: Props) {
  const [estado, formAction, pendiente] = useActionState(action, {} as EstadoAccion);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (estado.ok && limpiar) ref.current?.reset();
  }, [estado, limpiar]);

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmar && !window.confirm(confirmar)) return;
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }

  return (
    <form ref={ref} onSubmit={enviar} className={className} style={style}>
      {estado.error && <div className="alert" role="alert">{estado.error}</div>}
      {estado.ok && estado.mensaje && <div className="alert ok" role="status">{estado.mensaje}</div>}
      {children}
      <button
        type="submit"
        disabled={pendiente}
        className={`btn${peligro ? " cm-peligro" : " primary"}${compacto ? " cm-compacto" : ""}`}
      >
        {pendiente ? "Guardando…" : etiqueta}
      </button>
    </form>
  );
}
