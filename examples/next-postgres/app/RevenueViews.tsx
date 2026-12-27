"use client";
import { useState } from "react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  LabelList,
} from "recharts";
import { ResultSwitch, type ResultRow } from "./result-switch";
import { ResultView } from "./result-view";

// The host owns the request. No query or viewer credentials enter this component.
export function RevenueViews({
  rows,
  label,
  metric,
  dimension,
  format,
}: {
  rows: ResultRow[];
  label: string;
  metric: string;
  dimension: string;
  format: (n: number) => string;
}) {
  const [engine, setEngine] = useState("ECharts");
  if (!rows.length) return <p role="status">No data matches these filters.</p>;
  return (
    <div className="revenue-views">
      <div className="mcp-switch" role="group" aria-label="Chart library">
        {["ECharts", "Recharts"].map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={name === engine}
            onClick={() => setEngine(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {engine === "ECharts" ? (
        <ResultSwitch {...{ rows, label, dimension, metric, format }} />
      ) : (
        <div className="fb-result">
          <strong>{label}</strong>
          <ResultView
            label={label}
            columns={[dimension, metric]}
            rows={rows}
            cells={(r) => [r.name, r.value === null ? null : format(r.value)]}
          >
            <div
              role="img"
              aria-label={label}
              style={{ height: 126 }}
              data-library="recharts"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={rows}
                  margin={{ top: 24, left: 4, right: 4, bottom: 0 }}
                >
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    fontSize={12}
                  />
                  <YAxis hide />
                  <Bar
                    dataKey="value"
                    fill="#1765cf"
                    barSize={38}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  >
                    <LabelList
                      position="top"
                      formatter={(v: unknown) =>
                        v == null ? "" : format(Number(v))
                      }
                      fontSize={12}
                      fill="#304967"
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ResultView>
        </div>
      )}
    </div>
  );
}
