import React from "react";
import { drillStages, type Chart, type ChartDrill } from "@flash_board/schema";
export function DrillNavigation({
  chart,
  selection,
  onlyPeriod,
  onChange,
}: {
  chart: Chart;
  selection?: ChartDrill;
  onlyPeriod?: "current" | "previous";
  onChange: (value: ChartDrill | undefined) => void;
}) {
  const fields = drillStages(chart).map((s) => s.label),
    values = selection?.values ?? [],
    depth = values.length;
  const path = (count: number): ChartDrill => {
    const previousBuckets = selection?.previousBuckets?.filter(
      (i) => i < count,
    );
    return {
      values: values.slice(0, count),
      ...(previousBuckets?.length ? { previousBuckets } : {}),
    };
  };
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
              onChange(path(Math.min(index + 1, fields.length - 1)))
            }
          >
            {selection?.previousBuckets?.includes(index) && "Previous "}
            {fields[index]} = {value === null ? "Missing" : String(value)}
          </button>
        ))}
        {selection && (
          <button
            type="button"
            className="fb-small-button"
            onClick={() =>
              onChange(
                path(
                  selection.details
                    ? Math.min(depth, fields.length - 1)
                    : depth - 1,
                ),
              )
            }
          >
            ← Back
          </button>
        )}
        {chart.drilldown?.details &&
          chart.query.comparison &&
          (["current", "previous"] as const).map((period) => (
            <button
              type="button"
              key={period}
              className="fb-small-button"
              aria-pressed={
                !!selection?.details &&
                (selection.period ?? "current") === period
              }
              disabled={
                (!!onlyPeriod && onlyPeriod !== period) ||
                (!!selection?.details &&
                  (selection.period ?? "current") === period)
              }
              onClick={() =>
                onChange({ ...path(depth), details: true, period })
              }
            >
              {period === "current" ? "Current rows" : "Previous rows"}
            </button>
          ))}
        {chart.drilldown?.details &&
          !chart.query.comparison &&
          !selection?.details && (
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
        {onlyPeriod &&
          !selection?.details &&
          `${onlyPeriod === "current" ? "Current" : "Previous"} period only. No matching time bucket. `}
        {selection?.details
          ? chart.query.comparison
            ? `Source rows · ${selection.period === "previous" ? "Previous" : "Current"} period. Individual metric conditions may differ.`
            : "Source rows in this selection. Individual metric conditions may differ."
          : depth < fields.length - 1
            ? `Select a ${fields[depth]} to explore ${fields[depth + 1]}.`
            : chart.drilldown?.details
              ? `Select a ${fields[depth]} to view source rows.`
              : `Grouped by ${fields[depth]}.`}
      </p>
    </nav>
  );
}
