"use client";

import React, { useId, useState, type ReactNode } from "react";

type Cell = string | number | null;

// Both views belong to one result. The parent owns loading and authorization.
export function ResultView<Row>({
  label,
  columns,
  rows,
  cells,
  children,
  buttonClassName,
}: {
  label: string;
  columns: readonly string[];
  rows: readonly Row[];
  cells: (row: Row) => readonly Cell[];
  children: ReactNode;
  buttonClassName?: string;
}) {
  const id = useId();
  const [table, setTable] = useState(false);
  const action = table ? "View as chart" : "View as table";
  return (
    <div style={{ minWidth: 0 }}>
      <button
        type="button"
        className={buttonClassName}
        aria-controls={id}
        aria-label={action + " — " + label}
        onClick={() => setTable((v) => !v)}
      >
        {action}
      </button>
      <div id={id}>
        {table ? (
          <div
            tabIndex={0}
            role="region"
            aria-label={label + " data"}
            style={{ overflow: "auto", maxHeight: "24rem" }}
          >
            <table
              aria-label={label}
              style={{ width: "100%", fontVariantNumeric: "tabular-nums" }}
            >
              <thead>
                <tr>
                  {columns.map((column, i) => (
                    <th key={i} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    {cells(row).map((value, j) => (
                      <td key={j}>{value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
