// ==========================================================
// PDF del recibo de caja menor digital.
// GET /api/caja-menor/recibo/[id]/pdf
// - 401 sin sesión. El dueño descarga los suyos; quien ve todo / revisa / aprueba
//   tope, los de todos (lo decide datosPdfRecibo). Sin permiso o inexistente: 404.
// - Sale como descarga (attachment) con nosniff; nunca se guarda en caché.
// ==========================================================
import { NextResponse } from "next/server";
import { getUsuarioActual } from "@/lib/auth/current-user";
import { ErrorCajaMenor, datosPdfRecibo } from "@/lib/negocio/caja-menor";
import { pdfRecibo } from "@/lib/pdf/caja-menor/recibo";

const SEGURAS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;

function json(estado: number, mensaje: string): NextResponse {
  return NextResponse.json({ error: mensaje }, { status: estado, headers: SEGURAS });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await getUsuarioActual();
  if (!usuario) return json(401, "Sesión requerida.");

  const { id: idTexto } = await params;
  const id = /^\d{1,9}$/.test(idTexto) ? Number(idTexto) : 0;
  if (id <= 0) return json(404, "El recibo no existe.");

  try {
    const datos = await datosPdfRecibo(usuario, id);
    const bytes = await pdfRecibo(datos);
    const nombre = `Recibo-${datos.consecutivo}.pdf`;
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
    if (e instanceof ErrorCajaMenor) return json(404, "El recibo no existe.");
    console.error("caja-menor recibo pdf:", e);
    return json(500, "No se pudo generar el PDF.");
  }
}
