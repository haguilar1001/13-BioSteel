// Formatos de caja menor aptos para servidor y cliente (sin imports pesados).
const nf = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** $ 1.234.567 */
export const pesos = (n: number): string => `$ ${nf.format(Math.round(n))}`;

/** "2026-12-05" -> "05/12/2026" (fecha sola, sin zona horaria). */
export function fechaCorta(s: string): string {
  const [a, m, d] = s.split("-");
  return a && m && d ? `${d}/${m}/${a}` : s;
}
