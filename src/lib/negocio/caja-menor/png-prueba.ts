// Solo para pruebas (unitarias y prisma/prueba-caja-menor.ts): genera un PNG
// real para simular la firma dibujada en pantalla. No lo usa la app.
import { deflateSync } from "node:zlib";

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = TABLA_CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloque(tipo: string, datos: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
  const td = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** PNG válido en escala de grises (blanco) de ancho × alto, con CRC reales. */
export function pngPrueba(ancho = 300, alto = 100): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0); ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8; ihdr[9] = 0; // 8 bits, escala de grises
  const filas = Buffer.alloc((ancho + 1) * alto, 255);
  for (let y = 0; y < alto; y++) filas[y * (ancho + 1)] = 0; // filtro 0 por fila
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque("IHDR", ihdr), bloque("IDAT", deflateSync(filas)), bloque("IEND", Buffer.alloc(0)),
  ]);
}

