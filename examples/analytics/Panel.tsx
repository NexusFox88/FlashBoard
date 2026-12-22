import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@flash_board/client";
import { useAnalyticsQuery, useMetric } from "@flash_board/react";
import { init, use } from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";

use([BarChart, GridComponent, SVGRenderer]);
type Row = Record<string, unknown>;
function Bars({ rows }: { rows: Row[] }) {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = init(node.current!, undefined, { renderer: "svg" });
    chart.setOption({
      animation: false,
      grid: { left: 55, right: 12, bottom: 35, top: 20 },
      xAxis: { type: "category", data: rows.map((r) => String(r.market)) },
      yAxis: { type: "value" },
      series: [
        {
          type: "bar",
          data: rows.map((r) => Number(r.revenue)),
          itemStyle: { color: "#0756b8" },
        },
      ],
    });
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(node.current!);
    return () => {
      resize.disconnect();
      chart.dispose();
    };
  }, [rows]);
  return (
    <div
      ref={node}
      role="img"
      aria-label="Revenue by market"
      style={{ width: "100%", height: 220 }}
    />
  );
}

export function Panel({
  baseUrl,
  dashboardId,
  viewId,
  token,
  comparison = true,
}: {
  baseUrl: string;
  dashboardId: string;
  viewId: string;
  token: string;
  comparison?: boolean;
}) {
  const client = useMemo(
    () => createClient({ baseUrl, token }),
    [baseUrl, token],
  );
  const [bar, setBar] = useState(true);
  const [market, setMarket] = useState<string | null>(comparison ? "US" : null);
  const query = {
    viewId,
    ...(comparison
      ? {
          range: {
            kind: "absolute" as const,
            start: "2026-03-10",
            end: "2026-03-11",
          },
          baseline: {
            kind: "absolute" as const,
            start: "2026-02-10",
            end: "2026-02-11",
          },
        }
      : {}),
  };
  const metric = useMetric({
    client,
    dashboardId,
    ...query,
    metric: "revenue",
    filters:
      market == null ? [] : [{ field: "market", op: "eq", value: market }],
    explain: true,
  });
  const groups = useAnalyticsQuery({
    client,
    dashboardId,
    query: { ...query, metrics: ["revenue"], dimensions: ["market"] },
  });
  if (metric.error || groups.error)
    return <p role="alert">Revenue unavailable</p>;
  if (!groups.data || !metric.data)
    return <p role="status">Loading revenue…</p>;
  const row = metric.data.rows[0];
  if (!row || metric.value == null)
    return <p role="status">No revenue recorded</p>;
  const rate = row.revenue__change_rate;
  return (
    <section>
      <h2>{market ?? "All markets"} revenue</h2>
      <output>
        {String(metric.value)}
        {comparison && (
          <>
            {" "}
            / {String(row.revenue__previous ?? "—")} /{" "}
            {String(row.revenue__change ?? "—")} /{" "}
            {rate == null
              ? "—"
              : new Intl.NumberFormat("en", { style: "percent" }).format(
                  Number(rate),
                )}
          </>
        )}
      </output>
      <details>
        <summary>How is this calculated?</summary>
        {metric.data.definition?.metrics.map((m) => (
          <p key={m.id}>
            {m.label} · {m.operation}
          </p>
        ))}
      </details>
      <button type="button" onClick={() => setBar(!bar)}>
        {bar ? "Show table" : "Show chart"}
      </button>
      {bar ? (
        <Bars rows={groups.data.rows} />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Market</th>
              <th>Revenue</th>
            </tr>
          </thead>
          <tbody>
            {groups.data.rows.map((r) => (
              <tr key={String(r.market)}>
                <td>{String(r.market)}</td>
                <td>{String(r.revenue ?? "—")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <nav aria-label="Inspect a market">
        <button type="button" onClick={() => setMarket(null)}>
          All markets
        </button>
        {groups.data.rows
          .filter((r) => r.market != null && r.revenue != null)
          .map((r) => (
            <button
              type="button"
              key={String(r.market)}
              onClick={() => setMarket(String(r.market))}
            >
              {String(r.market)}
            </button>
          ))}
      </nav>
    </section>
  );
}
