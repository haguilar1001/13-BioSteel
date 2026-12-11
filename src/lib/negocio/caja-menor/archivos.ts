// ==========================================================
// Caja menor Bink — validación de archivos (soportes y comprobantes).
// Adaptado de SanitHelp (src/lib/soporteCajaMenor.ts) sin `sharp` ni pdfjs:
// - El tipo se decide por los BYTES MÁGICOS, nunca por la extensión ni por
//   el MIME que declare el navegador.
// - Permitidos: JPEG, PNG, WEBP, PDF. Máximo 5 MB (el navegador debe
//   comprimir la foto antes de subir).
// - PDF: debe terminar en %%EOF y no estar cifrado (/Encrypt).
// - Se guarda tal cual en ArchivoCajaMenor.contenido (Bytes).
// Al servir el archivo: usar el `mime` guardado, `Content-Disposition` con
// el nombre saneado y `X-Content-Type-Options: nosniff`.
// ==========================================================
import { ErrorCajaMenor } from "./reglas";

export const TOPE_ARCHIVO = 5 * 1024 * 1024;

export type MimeArchivo = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export interface ArchivoValidado {
  nombreArchivo: string;
  mime: MimeArchivo;
  tamano: number;
  /** Copia propia de los bytes (Uint8Array sobre ArrayBuffer, como lo pide Prisma Bytes). */
  contenido: Uint8Array<ArrayBuffer>;
}

const EXT: Record<MimeArchivo, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Tipo real según los primeros bytes; null si no es uno permitido. */
export function mimePorBytes(b: Uint8Array): MimeArchivo | null {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (buf.subarray(0, 1024).includes("%PDF-")) return "application/pdf";
  return null;
}

/** Nombre apto para mostrar y para Content-Disposition: sin rutas, control ni comillas. */
export function sanearNombre(nombre: string, ext: string, max = 100): string {
  let base = nombre.replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]{1,5}$/, "");
  base = base.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ._()\-]/g, "_").replace(/\s+/g, " ").replace(/^[._\s]+|[._\s]+$/g, "");
  if (!base) base = "soporte";
  return `${base.slice(0, max)}.${ext}`;
}

/** Valida bytes ya leídos. Lanza ErrorCajaMenor si no sirven. */
export function validarBytes(bytes: Buffer, nombreOriginal: string): ArchivoValidado {
  if (bytes.length === 0) throw new ErrorCajaMenor("El archivo está vacío.");
  if (bytes.length > TOPE_ARCHIVO) throw new ErrorCajaMenor("El archivo supera el máximo de 5 MB.");
  const mime = mimePorBytes(bytes);
  if (!mime) throw new ErrorCajaMenor("Formato no permitido: el archivo debe ser JPG, PNG, WEBP o PDF.");
  if (mime === "application/pdf") {
    const cola = bytes.subarray(Math.max(0, bytes.length - 1024)).toString("latin1");
    if (!cola.includes("%%EOF")) throw new ErrorCajaMenor("El PDF está incompleto o dañado.");
    if (bytes.includes("/Encrypt")) throw new ErrorCajaMenor("El PDF está protegido o cifrado: súbalo sin contraseña.");
  }
  return { nombreArchivo: sanearNombre(nombreOriginal, EXT[mime]), mime, tamano: bytes.length, contenido: new Uint8Array(bytes) };
}

/**
 * Valida el archivo de un formulario (FormData.get("archivo")).
 * Devuelve null si no se envió archivo; lanza ErrorCajaMenor si se envió y no sirve.
 */
export async function validarArchivo(f: FormDataEntryValue | null | undefined): Promise<ArchivoValidado | null> {
  if (!f || typeof f === "string" || f.size === 0) return null;
  if (f.size > TOPE_ARCHIVO) throw new ErrorCajaMenor("El archivo supera el máximo de 5 MB.");
  const bytes = Buffer.from(await f.arrayBuffer());
  return validarBytes(bytes, f.name ?? "");
}
