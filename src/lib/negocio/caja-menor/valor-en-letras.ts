// ==========================================================
// Valor en letras para el recibo de caja menor (español de Colombia).
//   valorEnLetras(20000)      → "Veinte mil pesos m/cte."
//   valorEnLetras(1)          → "Un peso m/cte."
//   valorEnLetras(21000)      → "Veintiún mil pesos m/cte."
//   valorEnLetras(1000000)    → "Un millón de pesos m/cte."
//   valorEnLetras(2500000000) → "Dos mil quinientos millones de pesos m/cte."
// Función PURA. Enteros de 0 a 999.999.999.999 (hasta cientos de miles de
// millones); lanza RangeError fuera de rango o si no es entero.
// ==========================================================

const UNIDADES = [
  "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve",
  "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve",
  "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
] as const;
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"] as const;
const CENTENAS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"] as const;

export const VALOR_MAXIMO_LETRAS = 999_999_999_999;

/**
 * 0..99. `apocope`: "uno" → "un" y "veintiuno" → "veintiún" (delante de
 * "mil", "millones" o "pesos").
 */
function decenas(n: number, apocope: boolean): string {
  if (n < 30) {
    if (apocope && n === 1) return "un";
    if (apocope && n === 21) return "veintiún";
    return UNIDADES[n]!;
  }
  const d = Math.floor(n / 10);
  const u = n % 10;
  if (u === 0) return DECENAS[d]!;
  return `${DECENAS[d]} y ${apocope && u === 1 ? "un" : UNIDADES[u]}`;
}

/** 1..999 (0 → ""). */
function centenas(n: number, apocope: boolean): string {
  if (n === 0) return "";
  if (n === 100) return "cien";
  const c = Math.floor(n / 100);
  const r = n % 100;
  const partes: string[] = [];
  if (c > 0) partes.push(CENTENAS[c]!);
  if (r > 0) partes.push(decenas(r, apocope));
  return partes.join(" ");
}

/** 1..999.999 (0 → ""). */
function miles(n: number, apocope: boolean): string {
  if (n === 0) return "";
  const m = Math.floor(n / 1000);
  const r = n % 1000;
  const partes: string[] = [];
  if (m === 1) partes.push("mil");
  else if (m > 1) partes.push(`${centenas(m, true)} mil`);
  if (r > 0) partes.push(centenas(r, apocope));
  return partes.join(" ");
}

/** Número en letras, en minúscula y sin "pesos" (p. ej. para pruebas o cantidades). */
export function numeroEnLetras(n: number, apocope = false): string {
  if (!Number.isSafeInteger(n) || n < 0 || n > VALOR_MAXIMO_LETRAS) {
    throw new RangeError(`Valor fuera de rango para letras: ${n}`);
  }
  if (n === 0) return "cero";
  const mm = Math.floor(n / 1_000_000);
  const r = n % 1_000_000;
  const partes: string[] = [];
  if (mm === 1) partes.push("un millón");
  else if (mm > 1) partes.push(`${miles(mm, true)} millones`);
  if (r > 0) partes.push(miles(r, apocope));
  return partes.join(" ");
}

/** "Veinte mil pesos m/cte." — valor en pesos colombianos enteros. */
export function valorEnLetras(valor: number): string {
  const texto = numeroEnLetras(valor, true);
  let frase: string;
  if (valor === 1) frase = "un peso";
  // Millones exactos llevan "de": "un millón de pesos", "dos mil millones de pesos".
  else if (valor >= 1_000_000 && valor % 1_000_000 === 0) frase = `${texto} de pesos`;
  else frase = `${texto} pesos`;
  return `${frase.charAt(0).toUpperCase()}${frase.slice(1)} m/cte.`;
}
