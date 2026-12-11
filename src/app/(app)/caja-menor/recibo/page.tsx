// Recibo de caja menor digital (móvil primero): el titular de sesión lo diligencia,
// firma en pantalla y se crea con su soporte EN_REVISION.
import {
  CIUDADES_RECIBO, ETIQUETA_ESTADO, TIPOS_ID_RECIBO, fondosParaLegalizar, hoyBogota, listarRubros, obtenerConfig, transferenciasParaLegalizar,
} from "@/lib/negocio/caja-menor";
import { paginaCM } from "../_util";
import { depurarPrellenado, leerPrellenadoRecibo } from "../_components/prellenado-recibo";
import { FormRecibo } from "./FormRecibo";

export default async function ReciboPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { u } = await paginaCM((x) => x.propia);
  const sp = await searchParams;
  const [ts, rubrosTodos, config, fondosVista] = await Promise.all([transferenciasParaLegalizar(u), listarRubros(), obtenerConfig(), fondosParaLegalizar(u)]);
  const fondos = fondosVista.map((f) => ({ id: f.id, nombre: f.nombre, esPrincipal: f.esPrincipal, monto: f.monto, disponible: f.saldo.disponible }));
  const rubros = rubrosTodos.filter((r) => r.activo).map((r) => ({ id: r.id, nombre: r.nombre }));
  // Prellenado que viene de Legalizar (o ?transferencia / ?fondo): solo lo que es de la usuaria y está pendiente.
  const hoy = hoyBogota();
  const inicial = depurarPrellenado(leerPrellenadoRecibo(sp), {
    saldos: new Map(ts.map((t) => [t.id, t.saldos.comprometido])),
    fondosIds: new Set(fondos.map((f) => f.id)),
    rubrosActivos: new Set(rubros.map((r) => r.id)),
    hoy,
  });

  return (
    <div className="card" style={{ maxWidth: 820 }}>
      <div className="chart-head">Recibo de caja menor</div>
      {rubros.length === 0 ? (
        <div className="empty">No hay rubros activos. Avise a Contabilidad.</div>
      ) : (
        <FormRecibo
          transferencias={ts.map((t) => ({ id: t.id, consecutivo: t.consecutivo, fecha: t.fecha, saldo: t.saldos.comprometido, etiquetaEstado: ETIQUETA_ESTADO[t.estado] }))}
          rubros={rubros}
          ciudades={[...CIUDADES_RECIBO]}
          tiposId={[...TIPOS_ID_RECIBO]}
          tope={config.topeSoporte}
          hoy={hoy}
          inicial={inicial}
          fondos={fondos}
        />
      )}
    </div>
  );
}
