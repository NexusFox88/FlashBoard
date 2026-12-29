"use client";
import React, { useState } from "react";
import { amount, Panel } from "./fb-panel";
export function Picker({
  label,
  values,
  selected,
  onPick,
}: {
  label: string;
  values: string[];
  selected: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="fs-pick" role="group" aria-label={label}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={selected === v}
          onClick={() => onPick(v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
export function Trend({
  title,
  labels,
  values,
}: {
  title: string;
  labels: string[];
  values: number[];
}) {
  const [index, point] = useState(values.length - 1);
  const max = values.reduce((peak, n) => Math.max(peak, n), 0) || 1;
  return (
    <Panel title={title} empty={!values.length}>
      <output className="fs-amount">
        {amount(values[index] ?? null, "$")} <small>{labels[index]}</small>
      </output>
      <div className="fs-trend">
        {values.map((n, i) => (
          <button
            key={labels[i]}
            type="button"
            aria-label={labels[i] + " " + amount(n, "$")}
            aria-pressed={i === index}
            onClick={() => point(i)}
            onFocus={() => point(i)}
            onMouseEnter={() => point(i)}
          >
            <span
              style={{
                height: (Math.max(0, n) / max) * 76 + "%",
                minHeight: n > 0 ? 2 : 0,
              }}
            />
            {labels[i]}
          </button>
        ))}
      </div>
      <details>
        <summary>View data table</summary>
        <table aria-label={title}>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">USD</th>
            </tr>
          </thead>
          <tbody>
            {labels.map((name, i) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{amount(values[i], "$")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Panel>
  );
}
