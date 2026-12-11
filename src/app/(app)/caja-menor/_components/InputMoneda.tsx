"use client";
// Campo de dinero: muestra puntos de mil mientras se escribe (1.000.000, sin decimales) y envía
// al servidor el entero limpio en un <input type="hidden" name={name}>. El texto visible NO tiene
// `name`, así que FormData, las server actions y el querystring de los formularios GET reciben
// siempre "1000000". Controlado (`value`/`onChange` con número) o no controlado (`defaultValue`).
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type InputHTMLAttributes } from "react";
import { digitosAntesDe, digitosDeValor, formatearDigitos, limpiarPegado, parsearMonto, posicionTrasDigitos, soloDigitos } from "./moneda";

type Base = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "type" | "inputMode" | "min" | "max" | "name">;

interface Props extends Base {
  /** Si se da, viaja un campo oculto con el entero limpio. */
  name?: string;
  defaultValue?: number | string | null;
  /** Controlado: el número actual (null = vacío). */
  value?: number | null;
  /** Recibe el número (o null si el campo queda vacío). */
  onChange?: (valor: number | null) => void;
  min?: number;
  max?: number;
}

export function InputMoneda({ name, defaultValue, value, onChange, min, max, required, ...resto }: Props) {
  const controlado = value !== undefined;
  const [interno, setInterno] = useState(() => digitosDeValor(defaultValue));
  const digitos = controlado ? digitosDeValor(value) : interno;
  const texto = formatearDigitos(digitos);
  const ref = useRef<HTMLInputElement>(null);
  const cursor = useRef<number | null>(null);

  // Restituye el cursor tras formatear (si no, React lo manda al final al insertar un punto).
  useLayoutEffect(() => {
    if (cursor.current !== null && ref.current && document.activeElement === ref.current) {
      ref.current.setSelectionRange(cursor.current, cursor.current);
    }
    cursor.current = null;
  });

  // form.reset() (FormAccion con `limpiar`) vuelve al valor inicial.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form || controlado) return;
    const alResetear = () => setInterno(digitosDeValor(defaultValue));
    form.addEventListener("reset", alResetear);
    return () => form.removeEventListener("reset", alResetear);
  }, [controlado, defaultValue]);

  // min/max (el texto no los valida solo).
  useEffect(() => {
    const n = parsearMonto(digitos);
    const el = ref.current;
    if (!el) return;
    el.setCustomValidity(
      n !== null && min !== undefined && n < min ? `El valor mínimo es ${formatearDigitos(String(min))}`
        : n !== null && max !== undefined && n > max ? `El valor máximo es ${formatearDigitos(String(max))}`
          : "",
    );
  }, [digitos, min, max]);

  function aplicar(nuevos: string, cursorEn: number | null) {
    cursor.current = cursorEn;
    if (!controlado) setInterno(nuevos);
    onChange?.(nuevos ? Number(nuevos) : null);
  }

  function alCambiar(e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    const nuevos = soloDigitos(raw);
    const antes = digitosAntesDe(raw, e.target.selectionStart ?? raw.length);
    aplicar(nuevos, posicionTrasDigitos(formatearDigitos(nuevos), Math.min(antes, nuevos.length)));
  }

  function alPegar(e: ClipboardEvent<HTMLInputElement>) {
    const pegado = e.clipboardData.getData("text");
    if (!pegado) return;
    e.preventDefault();
    const el = e.currentTarget;
    const ini = el.selectionStart ?? el.value.length;
    const fin = el.selectionEnd ?? ini;
    const dIzq = digitosAntesDe(el.value, ini);
    const dDer = digitos.slice(digitosAntesDe(el.value, fin));
    const mid = limpiarPegado(pegado);
    const nuevos = soloDigitos(digitos.slice(0, dIzq) + mid + dDer);
    aplicar(nuevos, posicionTrasDigitos(formatearDigitos(nuevos), Math.min(dIzq + mid.length, nuevos.length)));
  }

  return (
    <>
      <input
        {...resto}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={texto}
        onChange={alCambiar}
        onPaste={alPegar}
        required={required}
      />
      {name && <input type="hidden" name={name} value={digitos} disabled={resto.disabled} />}
    </>
  );
}
