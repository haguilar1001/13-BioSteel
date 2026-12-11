"use client";
// Selección de soportes para una nueva relación: casillas (todas marcadas al inicio) y total en vivo.
import { useMemo, useState } from "react";
import { fechaCorta, pesos } from "../../_fmt";

export interface SoporteElegible {
  id: number;
  fechaGasto: string;
  titular: string;
  rubro: string;
  cuentaSiesa: string;
  tercero: string;
  detalle: string;
  valor: number;
}

export function SeleccionSoportes({ soportes, maximo }: { soportes: SoporteElegible[]; maximo: number }) {
  const [marcados, setMarcados] = useState<Set<number>>(() => new Set(soportes.map((s) => s.id)));
  const total = useMemo(() => soportes.filter((s) => marcados.has(s.id)).reduce((a, s) => a + s.valor, 0), [soportes, marcados]);
  const todos = marcados.size === soportes.length;
  const excede = marcados.size > maximo;

  function alternar(id: number) {
    setMarcados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  return (
    <div>
      <div className="cm-rel-total" role="status" aria-live="polite">
        <span><b>{marcados.size}</b> de {soportes.length} soportes</span>
        <span>Total de la relación: <b>{pesos(total)}</b></span>
      </div>
      <div className={excede ? "alert" : "cm-nota"} role={excede ? "alert" : undefined} style={{ margin: "6px 0" }}>
        Una relación admite máximo {maximo} soportes (el PDF reúne todos los adjuntos).
        {excede ? ` Hay ${marcados.size} marcados: desmarque ${marcados.size - maximo} o acote el periodo y cree otra relación.` : ""}
      </div>
      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input
                  type="checkbox" checked={todos} aria-label="Marcar o desmarcar todos"
                  onChange={() => setMarcados(todos ? new Set() : new Set(soportes.map((s) => s.id)))}
                />
              </th>
              <th>Fecha</th><th>Colaborador</th><th>Rubro</th><th>Tercero</th><th>Detalle</th><th className="r">Valor</th>
            </tr>
          </thead>
          <tbody>
            {soportes.map((s) => (
              <tr key={s.id}>
                <td>
                  <input
                    type="checkbox" name="soporteId" value={s.id} checked={marcados.has(s.id)}
                    onChange={() => alternar(s.id)} aria-label={`Incluir soporte ${s.id}`}
                  />
                </td>
                <td>{fechaCorta(s.fechaGasto)}</td>
                <td>{s.titular}</td>
                <td>{s.rubro}{s.cuentaSiesa && <span className="cm-nota"> · {s.cuentaSiesa}</span>}</td>
                <td>{s.tercero}</td>
                <td>{s.detalle}</td>
                <td className="r num">{pesos(s.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
