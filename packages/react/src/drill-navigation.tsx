import React from "react";
import { drillStages, type Chart, type ChartDrill } from "@flash_board/schema";
export function DrillNavigation({
  chart,
  selection,
  onChange,
}: {
  chart: Chart;
  selection?: ChartDrill;
  onChange: (value: ChartDrill | undefined) => void;
}) {
  const fields = drillStages(chart).map((s) => s.label),
    values = selection?.values ?? [],
    depth = values.length;
  return (
    <nav className="fb-drill" aria-label={`${chart.title} exploration`}>
      <div className="fb-drill-path">
        <button
          type="button"
          className="fb-small-button"
          disabled={!selection}
          onClick={() => onChange(undefined)}
        >
          Overview
        </button>
        {values.map((value, index) => (
          <button
            key={index}
            type="button"
            className="fb-small-button"
            disabled={!selection?.details && index === depth - 1}
            onClick={() =>
              onChange({
                values: values.slice(0, Math.min(index + 1, fields.length - 1)),
              })
            }
          >
            {fields[index]} = {value === null ? "Missing" : String(value)}
          </button>
        ))}
        {selection && (
          <button
            type="button"
            className="fb-small-button"
            onClick={() =>
              onChange({
                values: values.slice(
                  0,
                  selection.details
                    ? Math.min(depth, fields.length - 1)
                    : depth - 1,
                ),
              })
            }
          >
            ← Back
          </button>
        )}
        {chart.drilldown?.details && !selection?.details && (
          <button
            type="button"
            className="fb-small-button"
            onClick={() => onChange({ values, details: true })}
          >
            Source rows
          </button>
        )}
      </div>
      <p>
        {selection?.details
          ? "Source rows in this selection. Individual metric conditions may differ."
          : depth < fields.length - 1
            ? `Select a ${fields[depth]} to explore ${fields[depth + 1]}.`
            : chart.drilldown?.details
              ? `Select a ${fields[depth]} to view source rows.`
              : `Grouped by ${fields[depth]}.`}
      </p>
    </nav>
  );
}
