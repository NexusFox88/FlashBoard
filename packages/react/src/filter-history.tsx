import React from "react";
import type {
  Dashboard,
  DateFilterValues,
  DateFilterValue,
  Filter,
} from "@flash_board/schema";
import type { useSelectionHistory } from "./selection-history.js";

export function dateSelectionLabel(value: DateFilterValue): string {
  if (value === null) return "All available dates";
  switch (value.kind) {
    case "comparison":
      return `${dateSelectionLabel(value.range)} vs ${typeof value.baseline === "string" ? value.baseline.replaceAll("_", " ") : dateSelectionLabel(value.baseline)}`;
    case "absolute":
    case "instant":
      return `${value.start} → ${value.end} (exclusive)`;
    case "current":
      return `Current ${value.unit}`;
    case "relative":
      return `Previous ${value.count} ${value.unit}${value.count === 1 ? "" : "s"}`;
    case "rolling":
      return `Last ${value.count} hours`;
  }
}
export function FilterHistory({
  dashboard,
  filters,
  dates,
  history,
}: {
  dashboard: Dashboard;
  filters: Filter[];
  dates: DateFilterValues;
  history: ReturnType<typeof useSelectionHistory>;
}) {
  const initial =
    !Object.keys(history.snapshot.values).length &&
    !Object.keys(history.snapshot.dates).length &&
    !Object.keys(history.snapshot.drills ?? {}).length;
  return (
    <section className="fb-selection" aria-label="Report selection">
      <div className="fb-selection-bar">
        <span className="fb-selection-label">Current selection</span>
        <nav aria-label="Filter history" className="fb-history-actions">
          <button
            type="button"
            className="fb-small-button"
            disabled={!history.index}
            onClick={() => history.go(history.index - 1)}
          >
            ← Undo
          </button>
          <button
            type="button"
            className="fb-small-button"
            disabled={history.index === history.entries.length - 1}
            onClick={() => history.go(history.index + 1)}
          >
            Redo →
          </button>
          <button
            type="button"
            className="fb-small-button"
            disabled={initial}
            onClick={history.reset}
          >
            Reset all
          </button>
        </nav>
      </div>
      <ul className="fb-selection-values" aria-label="Active viewer filters">
        {!filters.length && <li>All dimension values</li>}
        {filters.map((filter) => (
          <li key={filter.field}>
            <strong>
              {dashboard.filters?.find((f) => f.field === filter.field)?.label}
            </strong>
            <span>
              {filter.op === "eq" ? "=" : filter.op} {String(filter.value)}
            </span>
          </li>
        ))}
        {(dashboard.dateFilters ?? []).map((control) => (
          <li key={`date:${control.id}`}>
            <strong>{control.label}</strong>
            <span>{dateSelectionLabel(dates[control.id])}</span>
          </li>
        ))}
      </ul>
      <details className="fb-history-list">
        <summary>
          Selection history · {history.index} of {history.entries.length - 1}
        </summary>
        <ol>
          {history.entries.map((entry, index) => (
            <li key={index}>
              <button
                type="button"
                aria-current={index === history.index ? "step" : undefined}
                onClick={() => history.go(index)}
              >
                <span>{index === 0 ? "Start" : index}</span>
                {entry.label}
              </button>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
