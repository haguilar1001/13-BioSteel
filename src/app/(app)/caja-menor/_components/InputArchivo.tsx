"use client";
// Archivo de soporte (foto o PDF) pensado para el celular.
// - "Elegir archivo": galería, archivos o cámara según el teléfono.
// - "Tomar foto": abre directo la cámara trasera (capture="environment").
// Las imágenes se comprimen aquí con canvas (JPEG, lado mayor 1600 px, calidad 0,8) y el
// resultado reemplaza al original dentro del <input name=...>, que es el que viaja en el
// formulario. El servidor vuelve a validar todo por los bytes; esto solo ahorra datos.
// Adaptado de SanitHelp (InputSoporte.tsx).
import { useRef, useState } from "react";

const LADO = 1600;
const CALIDAD = 0.8;
const TOPE = 5 * 1024 * 1024;

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function comprimir(f: File): Promise<File> {
  // createImageBitmap aplica la orientación EXIF de la foto del celular.
  const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
  const esc = Math.min(1, LADO / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * esc));
  const h = Math.max(1, Math.round(bmp.height * esc));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("sin canvas");
  ctx.fillStyle = "#fff"; // PNG/WEBP con transparencia
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob: Blob | null = await new Promise((ok) => c.toBlob(ok, "image/jpeg", CALIDAD));
  if (!blob) throw new Error("sin blob");
  const nombre = f.name.replace(/\.[^.]+$/, "") || "soporte";
  return new File([blob], `${nombre}.jpg`, { type: "image/jpeg" });
}

interface Props {
  name?: string;
  requerido?: boolean;
  /** Texto de ayuda bajo los botones. */
  ayuda?: string;
}

export function InputArchivo({ name = "archivo", requerido = false, ayuda }: Props) {
  const principal = useRef<HTMLInputElement>(null);
  const camara = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");

  async function procesar(f: File | undefined) {
    const destino = principal.current;
    if (!destino) return;
    setError(""); setInfo("");
    if (!f) { destino.value = ""; return; }
    let final = f;
    if (f.type.startsWith("image/")) {
      try {
        setInfo("Comprimiendo…");
        const comp = await comprimir(f);
        if (comp.size < f.size || f.type !== "image/jpeg") final = comp;
      } catch {
        // Formato que el navegador no decodifica (p. ej. HEIC): se sube tal cual y el servidor decide.
        final = f;
      }
    }
    if (final.size > TOPE) {
      destino.value = "";
      setInfo("");
      setError(`El archivo pesa ${kb(final.size)}; el máximo es 5 MB. Elija una foto más liviana.`);
      return;
    }
    const dt = new DataTransfer();
    dt.items.add(final);
    destino.files = dt.files;
    setInfo(`${final.name} · ${kb(final.size)}${final !== f ? ` (antes ${kb(f.size)})` : ""}`);
  }

  return (
    <div className="cm-archivo">
      <div className="cm-archivo-botones">
        <label className="btn" style={{ cursor: "pointer" }}>
          Elegir archivo
          <input
            ref={principal} type="file" name={name} accept="image/*,application/pdf" required={requerido}
            className="cm-oculto-input" onChange={(e) => void procesar(e.currentTarget.files?.[0])}
          />
        </label>
        <button type="button" className="btn" onClick={() => camara.current?.click()}>Tomar foto</button>
        <input
          ref={camara} type="file" accept="image/*" capture="environment" className="cm-oculto-input" tabIndex={-1} aria-hidden
          onChange={(e) => { void procesar(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }}
        />
      </div>
      {info && <div className="cm-nota" role="status">{info}</div>}
      {error && <div className="cm-error" role="alert">{error}</div>}
      {ayuda && !info && !error && <div className="cm-nota">{ayuda}</div>}
    </div>
  );
}
