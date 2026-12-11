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

// ---------------- Fase 2: firma del recibo y foto de apoyo ----------------

/** Máximo de la firma: un trazo en PNG pesa pocos KB; 300 KB deja holgura sin admitir fotos. */
export const TOPE_FIRMA = 300 * 1024;
const FIRMA_MIN_LADO = 50;
const FIRMA_MAX_LADO = 4000;
const FIRMA_MAX_PIXELES = 4_000_000; // evita "bombas" de descompresión al dibujar el PDF

/**
 * Valida la firma dibujada en pantalla: PNG REAL (firma de 8 bytes, IHDR al
 * inicio con dimensiones razonables y bloque IEND al final), ≤ 300 KB.
 * Acepta los bytes o un data URL "data:image/png;base64,..." (lo que entrega
 * un canvas con toDataURL). No detecta una firma "en blanco": eso lo controla
 * la pantalla (exigir trazos antes de habilitar Guardar).
 */
export function validarFirmaPng(entrada: string | Uint8Array, nombre = "firma.png"): ArchivoValidado {
  let bytes: Buffer;
  if (typeof entrada === "string") {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(entrada.trim());
    if (!m) throw new ErrorCajaMenor("La firma debe ser una imagen PNG.");
    // Rechaza antes de decodificar si el texto ya excede el tope (base64 ≈ 4/3).
    if (m[1]!.length > Math.ceil((TOPE_FIRMA * 4) / 3) + 8) throw new ErrorCajaMenor("La firma es demasiado grande.");
    bytes = Buffer.from(m[1]!, "base64");
  } else {
    bytes = Buffer.from(entrada.buffer, entrada.byteOffset, entrada.byteLength);
  }
  if (bytes.length < 67) throw new ErrorCajaMenor("Falta la firma de quien recibe.");
  if (bytes.length > TOPE_FIRMA) throw new ErrorCajaMenor("La firma es demasiado grande.");
  if (mimePorBytes(bytes) !== "image/png") throw new ErrorCajaMenor("La firma debe ser una imagen PNG.");
  // IHDR: longitud 13 en el byte 8, tipo "IHDR" en 12..15, ancho/alto en 16..23.
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("latin1", 12, 16) !== "IHDR") {
    throw new ErrorCajaMenor("La firma no es un PNG válido.");
  }
  const ancho = bytes.readUInt32BE(16);
  const alto = bytes.readUInt32BE(20);
  if (ancho < FIRMA_MIN_LADO || alto < 20 || ancho > FIRMA_MAX_LADO || alto > FIRMA_MAX_LADO || ancho * alto > FIRMA_MAX_PIXELES) {
    throw new ErrorCajaMenor("La firma tiene un tamaño de imagen inválido.");
  }
  // Último bloque: longitud 0 + "IEND" + CRC (12 bytes).
  if (bytes.toString("latin1", bytes.length - 8, bytes.length - 4) !== "IEND") {
    throw new ErrorCajaMenor("La firma está incompleta o dañada.");
  }
  return { nombreArchivo: sanearNombre(nombre, "png"), mime: "image/png", tamano: bytes.length, contenido: new Uint8Array(bytes) };
}

/** La foto de apoyo del recibo (placa del taxi, producto) debe ser imagen, no PDF. */
export function exigirImagen(a: ArchivoValidado): ArchivoValidado {
  if (a.mime === "application/pdf") throw new ErrorCajaMenor("La foto de apoyo debe ser una imagen (JPG, PNG o WEBP).");
  return a;
}
