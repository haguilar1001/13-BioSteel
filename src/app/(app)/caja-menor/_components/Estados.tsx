// Etiquetas de estado de transferencias y soportes (colores del sistema: .tag .t-*).
import { ETIQUETA_ESTADO, ETIQUETA_ESTADO_REPOSICION, type EstadoReposicion, type EstadoSoporte, type EstadoTransferencia } from "@/lib/negocio/caja-menor";

const CLASE_TRANSFERENCIA: Record<EstadoTransferencia, string> = {
  PENDIENTE: "t-w2",
  PARCIAL: "t-w1",
  EN_REVISION: "t-blue",
  LEGALIZADA: "t-ok",
  VENCIDA: "t-bad",
};

export function EstadoTransferenciaTag({ estado }: { estado: EstadoTransferencia }) {
  return <span className={`tag ${CLASE_TRANSFERENCIA[estado]}`}>{ETIQUETA_ESTADO[estado]}</span>;
}

const CLASE_SOPORTE: Record<EstadoSoporte, string> = { EN_REVISION: "t-w1", APROBADO: "t-ok", RECHAZADO: "t-bad" };
const ETIQUETA_SOPORTE: Record<EstadoSoporte, string> = { EN_REVISION: "En revisión", APROBADO: "Aprobado", RECHAZADO: "Rechazado" };

export function EstadoSoporteTag({ estado }: { estado: string }) {
  const e = estado as EstadoSoporte;
  return <span className={`tag ${CLASE_SOPORTE[e] ?? "t-blue"}`}>{ETIQUETA_SOPORTE[e] ?? estado}</span>;
}

/** Visor de un archivo guardado (imagen o PDF) servido por la ruta autenticada del mismo origen. */
export function VisorArchivo({ tipo, id, mime, nombre }: { tipo: "soporte" | "transferencia" | "reintegro" | "reposicion"; id: number; mime: string; nombre: string }) {
  const url = `/api/caja-menor/archivo/${tipo}/${id}`;
  return (
    <div className="cm-visor">
      {mime === "application/pdf" ? (
        <iframe src={url} title={nombre} loading="lazy" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={nombre} loading="lazy" />
      )}
      <a href={url} target="_blank" rel="noopener noreferrer" className="cm-nota">Abrir en pestaña nueva ({nombre})</a>
    </div>
  );
}

const CLASE_REPOSICION: Record<EstadoReposicion, string> = { SOLICITADA: "t-w1", APROBADA: "t-blue", PAGADA: "t-ok", RECHAZADA: "t-bad", ANULADA: "t-w2" };

export function EstadoReposicionTag({ estado }: { estado: string }) {
  const e = estado as EstadoReposicion;
  return <span className={`tag ${CLASE_REPOSICION[e] ?? "t-blue"}`}>{ETIQUETA_ESTADO_REPOSICION[e] ?? estado}</span>;
}
