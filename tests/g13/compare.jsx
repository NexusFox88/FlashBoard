"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { init, use } from "echarts/core";
import { BarChart as EBar } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { Bar, BarChart, XAxis } from "recharts";
import { createViewerClient } from "@flash_board/client/viewer";
import { useAnalyticsQuery } from "@flash_board/react/hooks";
import { ResultChart } from "@flash_board/react/chart";
import "@flash_board/react/styles.css";
use([EBar, GridComponent, SVGRenderer]);
function ECharts({ rows }) {
  const ref = useRef(null);
  useEffect(() => {
    const chart = init(ref.current, undefined, { renderer: "svg" });
    chart.setOption({
      animation: false,
      xAxis: { type: "category", data: rows.map((row) => row.country) },
      yAxis: { type: "value" },
      series: [{ type: "bar", data: rows.map((row) => row.revenue) }],
    });
    return () => chart.dispose();
  }, [rows]);
  return <div id="echarts" style={{ width: 310, height: 210 }} ref={ref} />;
}
export function Saved({ grant, filters }) {
  const [mode, setMode] = useState("React");
  const client = useMemo(() => createViewerClient(grant), [grant]);
  const { data, error } = useAnalyticsQuery({
    client,
    dashboardId: grant.dashboardId,
    query: {
      viewId: grant.viewId,
      dimensions: ["country"],
      metrics: ["revenue"],
      filters,
    },
  });
  if (!data) return <p>{error ?? "Loading"}</p>;
  const rows = data.rows;
  return (
    <>
      <output>{rows.reduce((n, row) => n + Number(row.revenue), 0)}</output>
      {["React", "ECharts", "Recharts", "Table"].map((name) => (
        <button key={name} onClick={() => setMode(name)}>
          {name}
        </button>
      ))}
      {mode === "ECharts" ? (
        <ECharts rows={rows} />
      ) : mode === "Recharts" ? (
        <BarChart width={310} height={210} data={rows}>
          <XAxis dataKey="country" />
          <Bar dataKey="revenue" isAnimationActive={false} />
        </BarChart>
      ) : (
        <ResultChart
          data={data}
          title="Country"
          type={mode === "React" ? "bar" : "table"}
          x="country"
          y="revenue"
        />
      )}
    </>
  );
}
