// ==========================================================
// Archivo de caja menor (soporte, comprobante de transferencia, de reintegro o de pago de reposición).
// GET /api/caja-menor/archivo/[tipo]/[id]
// - 401 sin sesión. Dueño o quien ve todo / revisa (lo decide obtenerArchivo).
// - Sin permiso o inexistente: 404 con el mismo mensaje (no revela que existe).
// - Se sirve con el mime guardado (validado por bytes mágicos al subir),
//   nosniff y CSP restrictiva. Imágenes: `sandbox`. PDF: sin `sandbox` porque
//   el visor de PDF del navegador no funciona en un documento con sandbox;
//   un PDF no ejecuta HTML y va con nosniff y solo se enmarca desde el mismo origen.
// ==========================================================
import { NextResponse } from "next/server";
import { getUsuarioActual } from "@/lib/auth/current-user";
import { ErrorCajaMenor, obtenerArchivo, type TipoArchivo } from "@/lib/negocio/caja-menor";

const TIPOS: readonly string[] = ["soporte", "transferencia", "reintegro", "reposicion"];

function json(estado: number, mensaje: string): NextResponse {
  return NextResponse.json({ error: mensaje }, { status: estado, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ tipo: string; id: string }> }) {
  const usuario = await getUsuarioActual();
  if (!usuario) return json(401, "Sesión requerida.");

  const { tipo, id: idTexto } = await params;
  const id = /^\d{1,9}$/.test(idTexto) ? Number(idTexto) : 0;
  if (!TIPOS.includes(tipo) || id <= 0) return json(404, "El archivo no existe.");

  try {
    const a = await obtenerArchivo(usuario, tipo as TipoArchivo, id);
    const esPdf = a.mime === "application/pdf";
    const nombre = a.nombreArchivo.replace(/["\\\r\n]/g, "_");
    return new NextResponse(new Uint8Array(a.contenido), {
      status: 200,
      headers: {
        "Content-Type": a.mime,
        "Content-Length": String(a.contenido.byteLength),
        "Content-Disposition": `inline; filename="${nombre}"; filename*=UTF-8''${encodeURIComponent(a.nombreArchivo)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": esPdf ? "frame-ancestors 'self'" : "default-src 'none'; sandbox",
        "X-Frame-Options": "SAMEORIGIN",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof ErrorCajaMenor) return json(404, "El archivo no existe.");
    console.error("caja-menor archivo:", e);
    return json(500, "No se pudo leer el archivo.");
  }
}
