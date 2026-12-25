"use client";

import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { ResultView } from "./result-view";

use([BarChart, GridComponent, SVGRenderer]);

export type ResultRow = { name: string; value: number | null };
type Plot = {
  rows: readonly ResultRow[];
  label: string;
  format: (value: number) => string;
};

function Bars({ rows, format, label }: Plot) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const plot = init(root.current!, undefined, { renderer: "svg" });
    plot.setOption({
      animation: false,
      grid: { left: 8, right: 70, top: 6, bottom: 4, containLabel: true },
      xAxis: { type: "value", show: false },
      yAxis: {
        type: "category",
        inverse: true,
        data: rows.map((r) => r.name),
        axisLabel: { width: 68, overflow: "truncate", color: "#52657a" },
        axisTick: { show: false },
        axisLine: { show: false },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 24,
          data: rows.map((r) => r.value),
          itemStyle: { color: "#1765cf", borderRadius: 3 },
          label: {
            show: true,
            position: "right",
            color: "#304967",
            formatter: ({ dataIndex }: { dataIndex: number }) => {
              const value = rows[dataIndex].value;
              return value === null ? "" : format(value);
            },
          },
        },
      ],
    });
    const observer = new ResizeObserver(() => plot.resize());
    observer.observe(root.current!);
    return () => {
      observer.disconnect();
      plot.dispose();
    };
  }, [rows, format]);
  return (
    <div
      ref={root}
      role="img"
      aria-label={label}
      style={{ height: Math.max(108, rows.length * 42) }}
    />
  );
}

// Pass grouped rows from one authorized result. Keep missing values distinct from zero.
export function ResultSwitch({
  rows,
  label,
  dimension,
  metric,
  format = String,
}: Omit<Plot, "format"> & {
  format?: Plot["format"];
  dimension: string;
  metric: string;
}) {
  if (!rows.length) return <p role="status">No data</p>;
  if (
    rows.some((r) => r.value !== null && !Number.isFinite(r.value)) ||
    new Set(rows.map((r) => r.name)).size !== rows.length
  )
    return (
      <p role="alert">
        Expected distinct categories and finite numbers or null.
      </p>
    );
  return (
    <div className="fb-result">
      <strong>{label}</strong>
      <ResultView
        label={label}
        columns={[dimension, metric]}
        rows={rows}
        cells={(r) => [r.name, r.value === null ? null : format(r.value)]}
      >
        <Bars rows={rows} label={label} format={format} />
      </ResultView>
    </div>
  );
}
