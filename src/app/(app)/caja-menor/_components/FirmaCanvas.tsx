"use client";
// Firma en pantalla (táctil y mouse) para el recibo de caja menor.
// - Pointer events + `touch-action: none` (el dedo dibuja, no desplaza la página).
// - Alta resolución: el lienzo se escala por devicePixelRatio. Los trazos se guardan
//   normalizados (0..1), así que al girar el celular o cambiar el ancho se redibujan.
// - Al terminar cada trazo exporta un PNG transparente RECORTADO al trazo (máx. 640 px
//   de ancho, mucho menos de 300 KB) en un <input type="hidden" name={name}>.
// - Avisa al formulario con `onCambio({ vacia })`: sin trazos no se debe poder enviar.
// - La casilla "Firma el mismo colaborador" viaja como `firmoColaborador`.
// El servidor vuelve a validar que sea un PNG real y ≤ 300 KB (validarFirmaPng).
import { useCallback, useEffect, useRef, useState } from "react";

type Punto = [number, number]; // normalizado 0..1 (x sobre el ancho, y sobre el alto)

const ALTO_CSS = 180;
const GROSOR_CSS = 2.6;
const MAX_ANCHO_PNG = 640;
const TOPE_BYTES = 280 * 1024; // un poco por debajo de TOPE_FIRMA (300 KB) del servidor

interface Props {
  /** Nombre del campo con el data URL PNG. */
  name?: string;
  /** Nombre de la casilla "firma el mismo colaborador". */
  nombreCasilla?: string;
  onCambio?: (e: { vacia: boolean }) => void;
}

/** PNG recortado al trazo, o null si no hay trazos. */
function exportar(trazos: Punto[][], ancho: number, alto: number): string | null {
  const todos = trazos.flat();
  if (todos.length === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of todos) {
    x0 = Math.min(x0, x * ancho); x1 = Math.max(x1, x * ancho);
    y0 = Math.min(y0, y * alto); y1 = Math.max(y1, y * alto);
  }
  const margen = 8;
  x0 = Math.max(0, x0 - margen); y0 = Math.max(0, y0 - margen);
  x1 = Math.min(ancho, x1 + margen); y1 = Math.min(alto, y1 + margen);
  // El servidor exige al menos 50 x 20 px: se amplía la caja si el trazo es un punto.
  const cw = Math.max(x1 - x0, 60), ch = Math.max(y1 - y0, 30);
  for (let esc = Math.min(2, MAX_ANCHO_PNG / cw); esc > 0.2; esc *= 0.7) {
    const c = document.createElement("canvas");
    c.width = Math.max(50, Math.round(cw * esc));
    c.height = Math.max(20, Math.round(ch * esc));
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.scale(esc, esc);
    ctx.translate(-x0, -y0);
    pintar(ctx, trazos, ancho, alto, "#111827", GROSOR_CSS);
    const url = c.toDataURL("image/png");
    if (url.length * 0.75 <= TOPE_BYTES) return url;
  }
  return null;
}

function pintar(ctx: CanvasRenderingContext2D, trazos: Punto[][], ancho: number, alto: number, color: string, grosor: number): void {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = grosor;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const t of trazos) {
    if (t.length === 0) continue;
    if (t.length === 1) {
      ctx.beginPath();
      ctx.arc(t[0]![0] * ancho, t[0]![1] * alto, grosor / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(t[0]![0] * ancho, t[0]![1] * alto);
    for (let i = 1; i < t.length - 1; i++) {
      // curva suave: punto medio entre muestras consecutivas
      const mx = ((t[i]![0] + t[i + 1]![0]) / 2) * ancho;
      const my = ((t[i]![1] + t[i + 1]![1]) / 2) * alto;
      ctx.quadraticCurveTo(t[i]![0] * ancho, t[i]![1] * alto, mx, my);
    }
    const u = t[t.length - 1]!;
    ctx.lineTo(u[0] * ancho, u[1] * alto);
    ctx.stroke();
  }
}

export function FirmaCanvas({ name = "firma", nombreCasilla = "firmoColaborador", onCambio }: Props) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const trazos = useRef<Punto[][]>([]);
  const activo = useRef<Punto[] | null>(null);
  const medida = useRef({ w: 0, h: ALTO_CSS });
  const [valor, setValor] = useState("");
  const [vacia, setVacia] = useState(true);
  const [error, setError] = useState("");

  const redibujar = useCallback(() => {
    const c = lienzo.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, medida.current.w, medida.current.h);
    pintar(ctx, [...trazos.current, ...(activo.current ? [activo.current] : [])], medida.current.w, medida.current.h, "#111827", GROSOR_CSS);
  }, []);

  // Tamaño del lienzo = ancho de la caja, con resolución de pantalla.
  useEffect(() => {
    const c = lienzo.current, b = caja.current;
    if (!c || !b) return;
    const ajustar = () => {
      const w = Math.max(200, Math.floor(b.clientWidth));
      const dpr = window.devicePixelRatio || 1;
      medida.current = { w, h: ALTO_CSS };
      c.width = Math.round(w * dpr);
      c.height = Math.round(ALTO_CSS * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${ALTO_CSS}px`;
      redibujar();
    };
    ajustar();
    const ro = new ResizeObserver(ajustar);
    ro.observe(b);
    return () => ro.disconnect();
  }, [redibujar]);

  function publicar(): void {
    const sinTrazos = trazos.current.length === 0;
    if (sinTrazos) {
      setValor(""); setVacia(true); setError("");
      onCambio?.({ vacia: true });
      return;
    }
    const png = exportar(trazos.current, medida.current.w, medida.current.h);
    if (!png) {
      setValor(""); setVacia(true);
      setError("No se pudo generar la firma. Límpiela e intente de nuevo.");
      onCambio?.({ vacia: true });
      return;
    }
    setError("");
    setValor(png);
    setVacia(false);
    onCambio?.({ vacia: false });
  }

  function punto(e: React.PointerEvent<HTMLCanvasElement>): Punto {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  }

  function iniciar(e: React.PointerEvent<HTMLCanvasElement>): void {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activo.current = [punto(e)];
    redibujar();
  }
  function mover(e: React.PointerEvent<HTMLCanvasElement>): void {
    if (!activo.current) return;
    // getCoalescedEvents da todas las muestras entre fotogramas (trazo más fino en el celular)
    const evs = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
    const r = e.currentTarget.getBoundingClientRect();
    for (const ev of evs.length ? evs : [e.nativeEvent]) {
      activo.current.push([Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))]);
    }
    redibujar();
  }
  function terminar(): void {
    if (!activo.current) return;
    trazos.current.push(activo.current);
    activo.current = null;
    redibujar();
    publicar();
  }
  function limpiar(): void {
    trazos.current = [];
    activo.current = null;
    redibujar();
    publicar();
  }

  return (
    <div className="cm-firma">
      <div ref={caja} className="cm-firma-caja">
        <canvas
          ref={lienzo}
          className="cm-firma-lienzo"
          role="img"
          aria-label="Área para firmar con el dedo o el mouse"
          onPointerDown={iniciar}
          onPointerMove={mover}
          onPointerUp={terminar}
          onPointerCancel={terminar}
          onContextMenu={(e) => e.preventDefault()}
        />
        {vacia && <div className="cm-firma-ayuda" aria-hidden>Firme aquí</div>}
        <div className="cm-firma-linea" aria-hidden />
      </div>
      <input type="hidden" name={name} value={valor} />
      <div className="cm-firma-acciones">
        <button type="button" className="btn cm-compacto" onClick={limpiar} disabled={vacia}>Limpiar firma</button>
        <label className="cm-check">
          <input type="checkbox" name={nombreCasilla} />
          <span>Firma el mismo colaborador (no hay a quién pedir firma)</span>
        </label>
      </div>
      {error && <div className="cm-error" role="alert">{error}</div>}
    </div>
  );
}
