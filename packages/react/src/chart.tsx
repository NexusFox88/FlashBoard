"use client";

import React, { useState } from "react";
import type { Chart as Definition, QueryResult } from "@flash_board/schema";
import { Plot } from "./plot.js";
import { Metric, ResultTable } from "./result-cells.js";
import { useChart, type ChartOptions } from "./use-chart.js";

type Presentation = Pick<Definition, "type" | "title" | "x" | "y" | "series">;
export type ResultChartProps = Presentation & {
  data: QueryResult;
  onSelect?: (field: string, value: unknown) => void;
};

/** Render an existing authorized result. Changing the presentation never queries the server. */
export function ResultChart({ data, onSelect, ...chart }: ResultChartProps) {
  const [table, setTable] = useState(false);
  const graph = chart.type === "bar" || chart.type === "line";
  return (
    <section className="fb-dashboard" aria-label={chart.title}>
      <article className={`fb-chart fb-chart-${chart.type}`}>
        <header className="fb-chart-head">
          <h3>{chart.title}</h3>
          {graph && data.rows.length > 0 && (
            <button
              className="fb-small-button"
              type="button"
              onClick={() => setTable(!table)}
            >
              {table ? "Show chart" : "Show table"}
            </button>
          )}
        </header>
        {!data.rows.length ? (
          <p className="fb-empty">No data matches these filters.</p>
        ) : chart.type === "metric" ? (
          <Metric data={data} field={chart.y} />
        ) : !graph || table ? (
          <ResultTable data={data} />
        ) : (
          <Plot
            chart={chart}
            data={data}
            onSelect={onSelect ?? (() => setTable(true))}
          />
        )}
      </article>
    </section>
  );
}

export type ChartProps = Presentation &
  ChartOptions &
  Pick<ResultChartProps, "onSelect">;
/** Host-controlled presentation of one saved chart. No dashboard metadata request. */
export function Chart({
  type,
  title,
  x,
  y,
  series,
  onSelect,
  ...options
}: ChartProps) {
  const { data, error, retry } = useChart(options);
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <button type="button" onClick={retry}>
          Retry
        </button>
      </div>
    );
  if (!data) return <p role="status">Loading chart…</p>;
  return (
    <ResultChart
      data={data}
      type={type}
      title={title}
      x={x}
      y={y}
      series={series}
      onSelect={onSelect}
    />
  );
}
