import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { BarChart, Bar, XAxis, ResponsiveContainer } from "recharts";
import { init, use } from "echarts/core";
import { BarChart as EBar } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { useAnalytics } from "@flash_board/sdk/headless";

use([EBar, GridComponent, SVGRenderer]);

function Regions({ rows, onPick }) {
  const div = useRef(null);
  useEffect(() => {
    const chart = init(div.current, null, { renderer: "svg" });
    chart.setOption({
      animation: false,
      grid: { left: 18, right: 18, top: 15, bottom: 32 },
      xAxis: { type: "category", data: rows.map((row) => row.region) },
      yAxis: { type: "value", show: false },
      series: [
        { type: "bar", color: "#07867d", data: rows.map((row) => row.revenue) },
      ],
    });
    chart.on("click", ({ name }) => onPick(name));
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(div.current);
    return () => {
      resize.disconnect();
      chart.dispose();
    };
  }, [rows, onPick]);
  return (
    <div ref={div} style={{ height: 180 }} aria-label="Revenue in ECharts" />
  );
}

function Report() {
  const a = useAnalytics({
    endpoint: "/report",
    viewerKey: "demo-december",
    filters: [
      { field: "day", op: "gte", value: "2026-12-01" },
      { field: "day", op: "lt", value: "2027-01-01" },
    ],
  });
  if (a.error) return <button onClick={a.refresh}>{a.error} Retry</button>;
  if (a.loading) return <p>Loading…</p>;
  if (a.drill)
    return (
      <>
        <button onClick={a.back}>Back</button>
        <table>
          <caption>Orders with known cost · cents</caption>
          <thead>
            <tr>
              <th>Order</th>
              <th>Amount</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {a.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.amount}</td>
                <td>{r.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  const margin = a.charts.find((c) => c.id === "margin");
  const info = margin.explanation;
  const rows = a.charts.find((c) => c.id === "byRegion").data.rows;
  const pick = (region) => a.select("region", region);
  return (
    <>
      <h1>December sales</h1>
      <button onClick={() => a.clear()}>All regions</button>
      {rows.map((r) => (
        <button key={r.region} onClick={() => pick(r.region)}>
          {r.region} · {r.revenue}¢
        </button>
      ))}
      <p role="status">
        Margin{" "}
        {info.denominator
          ? ((100 * info.numerator) / info.denominator).toFixed(1) + "%"
          : "unknown"}
      </p>
      <p>
        {info.formula} · {info.numerator} / {info.denominator} · {info.excluded}{" "}
        excluded
      </p>
      <button onClick={() => a.records("margin")}>Priced orders</button>
      <h2>Recharts</h2>
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={rows}>
          <XAxis dataKey="region" />
          <Bar
            dataKey="revenue"
            fill="#1457ca"
            isAnimationActive={false}
            onClick={(entry) => pick(entry.payload.region)}
          />
        </BarChart>
      </ResponsiveContainer>
      <h2>Apache ECharts</h2>
      <Regions rows={rows} onPick={pick} />
    </>
  );
}
createRoot(document.querySelector("main")).render(<Report />);
