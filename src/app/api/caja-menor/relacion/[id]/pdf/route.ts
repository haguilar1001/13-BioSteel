// ==========================================================
// PDF de la relación de legalización (portada + soportes adjuntos).
// GET /api/caja-menor/relacion/[id]/pdf
// - 401 sin sesión. Solo Contabilidad (cajamenor.revisar) o quien tiene
//   cajamenor.ver (lo decide datosPdfRelacion). Sin permiso o inexistente: 404.
// - 413 si los adjuntos suman más de 120 MB (se pide partir la relación).
// - Sale como descarga (attachment) con nosniff; nunca se guarda en caché.
// ==========================================================
import { NextResponse } from "next/server";
import { getUsuarioActual } from "@/lib/auth/current-user";
import { ErrorCajaMenor, ErrorRelacionGrande, datosPdfRelacion } from "@/lib/negocio/caja-menor";
import { pdfRelacion } from "@/lib/pdf/caja-menor/relacion";

const SEGURAS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;

function json(estado: number, mensaje: string): NextResponse {
  return NextResponse.json({ error: mensaje }, { status: estado, headers: SEGURAS });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await getUsuarioActual();
  if (!usuario) return json(401, "Sesión requerida.");

  const { id: idTexto } = await params;
  const id = /^\d{1,9}$/.test(idTexto) ? Number(idTexto) : 0;
  if (id <= 0) return json(404, "La relación no existe.");

  try {
    const datos = await datosPdfRelacion(usuario, id);
    const bytes = await pdfRelacion(datos, usuario);
    const nombre = `Relacion-${datos.relacion.consecutivo}.pdf`;
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        ...SEGURAS,
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename="${nombre}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      },
    });
  } catch (e) {
    if (e instanceof ErrorRelacionGrande) return json(413, e.message);
    if (e instanceof ErrorCajaMenor) return json(404, "La relación no existe.");
    console.error("caja-menor relacion pdf:", e);
    return json(500, "No se pudo generar el PDF.");
  }
}
