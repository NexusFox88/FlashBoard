"use client";
import { useEffect, useRef, useState } from "react";
import { init, use } from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
use([BarChart, GridComponent, SVGRenderer]);

function Bars({ rows, format, label }) {
  const root = useRef(null);
  useEffect(() => {
    const plot = init(root.current, undefined, { renderer: "svg" });
    plot.setOption({
      animation: false,
      grid: { left: 36, right: 80, top: 5, bottom: 0 },
      xAxis: { type: "value", show: false },
      yAxis: {
        type: "category",
        data: rows.map((r) => r.name),
        axisTick: { show: false },
        axisLine: { show: false },
      },
      series: [
        {
          type: "bar",
          barWidth: 28,
          data: rows.map((r) => Number(r.value)),
          itemStyle: { color: "#1765cf" },
          label: {
            show: true,
            position: "right",
            formatter: (p) => format(p.value),
          },
        },
      ],
    });
    const observer = new ResizeObserver(() => plot.resize());
    observer.observe(root.current);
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
      style={{ height: Math.max(160, rows.length * 42) }}
    />
  );
}

// Accept already authorized, grouped rows. No SDK or data fetching here.
export function ResultSwitch({
  rows,
  label,
  dimension,
  metric,
  format = String,
}) {
  const [table, setTable] = useState(false);
  if (!rows.length) return <p role="status">No data</p>;
  return (
    <>
      <header>
        <strong>{label}</strong>
        <button type="button" onClick={() => setTable((v) => !v)}>
          {table ? "Chart" : "Table"}
        </button>
      </header>
      {table ? (
        <table aria-label={label}>
          <thead>
            <tr>
              <th scope="col">{dimension}</th>
              <th scope="col">{metric}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, value }) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{format(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Bars rows={rows} label={label} format={format} />
      )}
    </>
  );
}
