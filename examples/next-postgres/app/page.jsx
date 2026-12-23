"use client";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@flash_board/client";
import { init, use } from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
use([BarChart, GridComponent, SVGRenderer]);
const usd = (value) => "$" + Number(value).toLocaleString("en-US");
function Bars({ rows }) {
  const root = useRef(null);
  useEffect(() => {
    const plot = init(root.current, undefined, { renderer: "svg" });
    plot.setOption({
      animation: false,
      grid: { left: 36, right: 80, top: 5, bottom: 0 },
      xAxis: { type: "value", show: false },
      yAxis: {
        type: "category",
        data: rows.map((r) => r.country),
        axisTick: { show: false },
        axisLine: { show: false },
      },
      series: [
        {
          type: "bar",
          barWidth: 28,
          data: rows.map((r) => Number(r.revenue)),
          itemStyle: { color: "#1765cf" },
          label: {
            show: true,
            position: "right",
            formatter: (p) => usd(p.value),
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
  }, [rows]);
  return (
    <div
      ref={root}
      role="img"
      aria-label="Revenue by country"
      style={{ height: 160 }}
    />
  );
}
async function send(action, account) {
  const response = await fetch("/api/viewer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, account }),
  });
  if (!response.ok) throw Error("Session unavailable");
  return response.json();
}
export default function Home() {
  const [data, setData] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [table, setTable] = useState(false);
  async function select(account) {
    setData(null);
    setBusy(true);
    setError(false);
    setTable(false);
    try {
      if (!account) {
        await send("logout");
        return;
      }
      await send("login", account);
      const frame = await send("iframe");
      const viewer = await send("custom");
      const client = createClient({
        baseUrl: viewer.baseUrl,
        token: viewer.token,
      });
      const { rows } = await client.queryAnalytics(viewer.dashboardId, {
        viewId: viewer.viewId,
        metrics: ["revenue"],
        dimensions: ["country"],
        orderBy: [{ field: "country", direction: "asc" }],
      });
      setData({ account, frame, rows });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <header>
        <span>Northwind / Reports</span>
        <small>Local test accounts</small>
      </header>
      <h1>Order revenue</h1>
      <nav>
        {["Ada", "Ben"].map((a, i) => (
          <button
            key={a}
            disabled={busy}
            aria-pressed={data?.account === a}
            onClick={() => select(a)}
          >
            {a} · {i ? "Beta" : "Acme"}
          </button>
        ))}
        <button disabled={busy} onClick={() => select(null)}>
          Sign out
        </button>
      </nav>
      {busy && <p role="status">Checking membership…</p>}
      {error && (
        <p role="alert">
          Session unavailable. Restart the sample and try again.
        </p>
      )}
      {!data && !busy && !error && <p>Choose an account to view its orders.</p>}
      {data && (
        <>
          <section>
            <header>
              <strong>Custom chart</strong>
              <button onClick={() => setTable(!table)}>
                {table ? "Chart" : "Table"}
              </button>
            </header>
            <output>
              {usd(
                data.rows.reduce((total, r) => total + Number(r.revenue), 0),
              )}
            </output>
            {table ? (
              <table>
                <thead>
                  <tr>
                    <th>Country</th>
                    <th>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.country}>
                      <td>{r.country}</td>
                      <td>{usd(r.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Bars rows={data.rows} />
            )}
          </section>
          <h2>Embedded dashboard</h2>
          <iframe
            title="Order revenue"
            src={data.frame.url}
            referrerPolicy="no-referrer"
          />
        </>
      )}
    </main>
  );
}
