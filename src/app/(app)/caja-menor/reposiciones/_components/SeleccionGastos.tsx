"use client";
// Gastos aprobados que puede incluir una reposición: todos marcados al inicio y total en vivo.
import { useMemo, useState } from "react";
import { fechaCorta, pesos } from "../../_fmt";

export interface GastoElegible {
  id: number;
  fechaGasto: string;
  rubro: string;
  tercero: string;
  detalle: string;
  /** "Recibo RCM-…" o "Anticipo" para los legalizados de anticipos (fondo principal). */
  origen: string;
  valor: number;
}

export function SeleccionGastos({ gastos }: { gastos: GastoElegible[] }) {
  const [marcados, setMarcados] = useState<Set<number>>(() => new Set(gastos.map((g) => g.id)));
  const total = useMemo(() => gastos.filter((g) => marcados.has(g.id)).reduce((a, g) => a + g.valor, 0), [gastos, marcados]);
  const todos = marcados.size === gastos.length;

  function alternar(id: number) {
    setMarcados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  return (
    <div>
      <div className="cm-fondo-total" role="status" aria-live="polite">
        <span><b>{marcados.size}</b> de {gastos.length} gastos</span>
        <span>Total de la reposición: <b>{pesos(total)}</b></span>
      </div>
      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input
                  type="checkbox" checked={todos} aria-label="Marcar o desmarcar todos"
                  onChange={() => setMarcados(todos ? new Set() : new Set(gastos.map((g) => g.id)))}
                />
              </th>
              <th>Fecha</th><th>Rubro</th><th>Tercero</th><th>Detalle</th><th>Origen</th><th className="r">Valor</th>
            </tr>
          </thead>
          <tbody>
            {gastos.map((g) => (
              <tr key={g.id}>
                <td>
                  <input
                    type="checkbox" name="soporteId" value={g.id} checked={marcados.has(g.id)}
                    onChange={() => alternar(g.id)} aria-label={`Incluir gasto ${g.id}`}
                  />
                </td>
                <td>{fechaCorta(g.fechaGasto)}</td><td>{g.rubro}</td><td>{g.tercero}</td><td>{g.detalle}</td><td>{g.origen}</td>
                <td className="r num">{pesos(g.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
