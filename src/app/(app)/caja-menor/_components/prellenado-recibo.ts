// Prellenado del recibo digital desde Legalizar (lógica pura, sin React ni servidor).
// Al elegir «Recibo de caja menor» en Legalizar, lo ya diligenciado viaja por querystring a
// /caja-menor/recibo: son datos cortos (no hay firma ni archivos) y la URL queda recargable.
// El destinatario NO confía en nada: la página filtra con lo que el usuario realmente tiene
// pendiente (ver `depurarPrellenado`) y el servidor vuelve a validar al guardar.

export interface PrellenadoRecibo {
  /** Fondo fijo elegido (excluye transferencias). */
  fondoId?: number;
  /** Transferencias marcadas con el valor aplicado (0 = sin valor aún). */
  aplicaciones: { transferenciaId: number; valor: number }[];
  valor?: number;
  rubroId?: number;
  fecha?: string;
  pagadoA?: string;
  numeroId?: string;
  concepto?: string;
}

type SP = Record<string, string | string[] | undefined>;

const MAX = { pagadoA: 150, numeroId: 30, concepto: 500 } as const;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const entero = (v: string | undefined, max = 9): number | undefined =>
  v && new RegExp(`^\\d{1,${max}}$`).test(v) && Number(v) > 0 ? Number(v) : undefined;

/** Querystring (sin "?") con lo diligenciado; vacío si no hay nada. Omite lo vacío. */
export function armarQueryRecibo(p: PrellenadoRecibo): string {
  const q = new URLSearchParams();
  if (p.fondoId) q.set("fondo", String(p.fondoId));
  else if (p.aplicaciones.length > 0) q.set("t", p.aplicaciones.map((a) => `${a.transferenciaId}:${Math.max(0, Math.trunc(a.valor))}`).join(","));
  if (p.valor && p.valor > 0) q.set("valor", String(Math.trunc(p.valor)));
  if (p.rubroId) q.set("rubro", String(p.rubroId));
  if (p.fecha && FECHA.test(p.fecha)) q.set("fecha", p.fecha);
  const txt = (k: string, v: string | undefined, max: number) => { const t = (v ?? "").trim().slice(0, max); if (t) q.set(k, t); };
  txt("pagadoA", p.pagadoA, MAX.pagadoA);
  txt("numeroId", p.numeroId, MAX.numeroId);
  txt("concepto", p.concepto, MAX.concepto);
  return q.toString();
}

/** Lee el querystring de la página del recibo (sin validar contra datos del usuario). Compatible con ?transferencia=ID. */
export function leerPrellenadoRecibo(sp: SP): PrellenadoRecibo {
  const uno = (k: string): string | undefined => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };
  const aplicaciones: PrellenadoRecibo["aplicaciones"] = [];
  for (const parte of (uno("t") ?? "").split(",").slice(0, 50)) {
    const [id, valor] = parte.split(":");
    const transferenciaId = entero(id);
    if (!transferenciaId || aplicaciones.some((a) => a.transferenciaId === transferenciaId)) continue;
    aplicaciones.push({ transferenciaId, valor: entero(valor, 12) ?? 0 });
  }
  const unica = entero(uno("transferencia"));
  if (unica && !aplicaciones.some((a) => a.transferenciaId === unica)) aplicaciones.push({ transferenciaId: unica, valor: 0 });
  const fecha = uno("fecha");
  const txt = (k: string, max: number) => (uno(k) ?? "").trim().slice(0, max) || undefined;
  return {
    fondoId: entero(uno("fondo")),
    aplicaciones,
    valor: entero(uno("valor"), 12),
    rubroId: entero(uno("rubro")),
    fecha: fecha && FECHA.test(fecha) ? fecha : undefined,
    pagadoA: txt("pagadoA", MAX.pagadoA),
    numeroId: txt("numeroId", MAX.numeroId),
    concepto: txt("concepto", MAX.concepto),
  };
}

export interface ContextoPrellenado {
  /** Transferencias del usuario con saldo pendiente (id -> saldo por legalizar). */
  saldos: Map<number, number>;
  /** Fondos activos del usuario. */
  fondosIds: Set<number>;
  rubrosActivos: Set<number>;
  /** "AAAA-MM-DD" de hoy en Colombia: no se admiten fechas futuras. */
  hoy: string;
}

/**
 * Deja solo lo que corresponde al usuario; lo demás se ignora en silencio. Con fondo válido se
 * descartan las transferencias; el valor aplicado se recorta al saldo pendiente de cada una.
 */
export function depurarPrellenado(p: PrellenadoRecibo, c: ContextoPrellenado): PrellenadoRecibo {
  const fondoId = p.fondoId && c.fondosIds.has(p.fondoId) ? p.fondoId : undefined;
  const aplicaciones = fondoId ? [] : p.aplicaciones
    .filter((a) => c.saldos.has(a.transferenciaId))
    .map((a) => ({ transferenciaId: a.transferenciaId, valor: Math.min(a.valor, c.saldos.get(a.transferenciaId) ?? 0) }));
  return {
    ...p,
    fondoId,
    aplicaciones,
    rubroId: p.rubroId && c.rubrosActivos.has(p.rubroId) ? p.rubroId : undefined,
    fecha: p.fecha && p.fecha <= c.hoy && !Number.isNaN(Date.parse(`${p.fecha}T00:00:00Z`)) ? p.fecha : undefined,
  };
}
