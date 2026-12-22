// ==========================================================
// Sedes de Fundación Campbell (Barranquilla) en las cirugías.
// SIESA factura las dos sedes al mismo cliente; lo que las distingue es el
// prefijo del Nro documento: PJM = José Mejía (Soledad), desde el 14-dic-2026.
// La columna de sucursal no sirve: en Campbell trae casi siempre el convenio.
// ==========================================================
import type { Prisma } from "@prisma/client";

export const IPS_CAMPBELL = "FUNDACION CAMPBELL";
const PREFIJO_JOSE_MEJIA = "PJM-";

export type SedeCx = "campbell" | "jose-mejia";
export const SEDES_CX: { clave: SedeCx; nombre: string }[] = [
  { clave: "campbell", nombre: "Campbell (sede principal)" },
  { clave: "jose-mejia", nombre: "José Mejía (Soledad)" },
];

/** Condición de una sede. José Mejía cuenta todo PJM, aunque el cliente sea otro. */
export function whereSede(sede: SedeCx): Prisma.CirugiaWhereInput {
  return sede === "jose-mejia"
    ? { nroDocumento: { startsWith: PREFIJO_JOSE_MEJIA } }
    : { ips: IPS_CAMPBELL, NOT: { nroDocumento: { startsWith: PREFIJO_JOSE_MEJIA } } };
}
