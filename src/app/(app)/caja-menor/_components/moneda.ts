// Lógica pura del campo de dinero (InputMoneda): formato colombiano con puntos de mil,
// sin decimales. Sin imports de React para poder probarla con node --test.

/** Máximo de dígitos de un monto (999.999.999.999): evita desbordar enteros seguros y errores de tecleo. */
export const MAX_DIGITOS_MONTO = 12;

/** Solo los dígitos, sin ceros a la izquierda y con tope de MAX_DIGITOS_MONTO. "0" y "" → "". */
export function soloDigitos(texto: string): string {
  return texto.replace(/\D/g, "").replace(/^0+/, "").slice(0, MAX_DIGITOS_MONTO);
}

/**
 * Limpia un texto PEGADO ("$ 1.234.567", "1,234,567", "$ 1.234.567,00", "1234567.50") → dígitos.
 * Decisión sobre decimales: si el texto termina en coma o punto seguido de 1 o 2 dígitos
 * ("...,00", "...,5", "....50") esa parte son centavos y se descarta (no se redondea). Un separador
 * seguido de exactamente 3 dígitos es de miles ("1.234", "1,234") y se conserva. Al escribir a mano
 * NO se aplica: la coma y el punto se ignoran sin más (ver soloDigitos).
 */
export function limpiarPegado(texto: string): string {
  const t = texto.trim().replace(/[,.]\d{1,2}$/, "");
  return soloDigitos(t);
}

/** "1234567" → "1.234.567" (acepta cualquier texto: solo usa los dígitos). */
export function formatearDigitos(digitos: string): string {
  return soloDigitos(digitos).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Entero del texto del campo, o null si está vacío (o es 0). */
export function parsearMonto(texto: string): number | null {
  const d = soloDigitos(texto);
  return d ? Number(d) : null;
}

/** Texto de dígitos para un valor inicial o controlado (número, texto o vacío). */
export function digitosDeValor(v: number | string | null | undefined): string {
  if (v == null) return "";
  return typeof v === "number" ? soloDigitos(String(Math.trunc(v))) : limpiarPegado(v);
}

/** Cuántos dígitos hay en `texto` antes de la posición `pos`. */
export function digitosAntesDe(texto: string, pos: number): number {
  return texto.slice(0, Math.max(0, pos)).replace(/\D/g, "").length;
}

/** Posición en `formateado` justo después del dígito número `n` (0 = al inicio). */
export function posicionTrasDigitos(formateado: string, n: number): number {
  if (n <= 0) return 0;
  let visto = 0;
  for (let i = 0; i < formateado.length; i++) {
    if (/\d/.test(formateado[i]!)) {
      visto++;
      if (visto === n) return i + 1;
    }
  }
  return formateado.length;
}
