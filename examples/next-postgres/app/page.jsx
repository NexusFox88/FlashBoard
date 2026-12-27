"use client";
import { useEffect, useRef, useState } from "react";
import { createViewerClient } from "@flash_board/client/viewer";
import { RevenueViews } from "./RevenueViews";
const usd = (value) => "$" + Number(value).toLocaleString("en-US");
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
    [error, setError] = useState(false);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  async function changeCountry(country) {
    if (!data || busy || country === data.country) return;
    setBusy(true);
    setData({ ...data, country, rows: null });
    const signal = active.current.signal;
    try {
      const rows = await data.load(country);
      signal.throwIfAborted();
      setData({ ...data, country, rows, requests: data.requests + 1 });
    } catch {
      if (signal.aborted) return;
      setData(null);
      setError(true);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function select(account) {
    setData(null);
    setBusy(true);
    setError(false);
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;

    try {
      if (!account) {
        await send("logout");
        return;
      }
      await send("login", account);
      const headless =
        new URLSearchParams(window.location.search).get("view") === "headless";
      const frame = headless ? null : await send("iframe");
      const viewer = await send("custom");
      const client = createViewerClient({
        baseUrl: viewer.baseUrl,
        token: viewer.token,
      });
      const catalog = await client.analyticsCatalog(viewer.dashboardId, {
        signal,
      });
      if (
        catalog.viewId !== viewer.viewId ||
        !catalog.metrics.some((m) => m.id === "revenue") ||
        !catalog.dimensions.includes("country") ||
        !catalog.filters.includes("country")
      )
        throw Error("Revenue unavailable");
      async function load(country) {
        const { rows, columns, truncated } = await client.queryAnalytics(
          viewer.dashboardId,
          {
            ...(country
              ? { filters: [{ field: "country", op: "eq", value: country }] }
              : {}),
            viewId: viewer.viewId,
            metrics: ["revenue"],
            dimensions: ["country"],
            orderBy: [{ field: "country", direction: "asc" }],
          },
          { signal },
        );
        if (
          truncated !== false ||
          !["country", "revenue"].every((f) => columns.includes(f)) ||
          rows.some(
            (r) =>
              typeof r.country !== "string" ||
              !["string", "number"].includes(typeof r.revenue) ||
              String(r.revenue).trim() === "" ||
              !Number.isFinite(Number(r.revenue)),
          )
        ) {
          throw Error("Incomplete revenue result");
        }
        return rows;
      }
      const rows = await load("");
      signal.throwIfAborted();
      setData({
        account,
        frame,
        load,
        requests: 1,
        country: "",
        rows,
      });
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      if (!signal.aborted) setBusy(false);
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
        <button disabled={busy && !data} onClick={() => select(null)}>
          Sign out
        </button>
      </nav>
      {busy && <p role="status">Loading report…</p>}
      {error && (
        <p role="alert">
          Report unavailable or incomplete. Select an account to retry.
        </p>
      )}
      {!data && !busy && !error && <p>Choose an account to view its orders.</p>}
      {data && (
        <>
          <section>
            <label>
              Chart market{" "}
              <select
                value={data.country}
                disabled={busy}
                onChange={(e) => changeCountry(e.target.value)}
              >
                <option value="">All markets</option>
                <option value="GB">GB</option>
                <option value="US">US</option>
              </select>
            </label>
            <small aria-live="polite">
              Grouped queries this login · {data.requests}
            </small>
            {data.rows?.length === 0 && (
              <p role="status">No orders match this market.</p>
            )}
            {data.rows?.length > 0 && (
              <>
                <output>
                  {usd(
                    data.rows.reduce(
                      (total, r) => total + Number(r.revenue),
                      0,
                    ),
                  )}
                </output>
                <RevenueViews
                  label="Revenue by country"
                  dimension="Country"
                  metric="Revenue"
                  format={usd}
                  rows={data.rows.map((r) => ({
                    name: r.country,
                    value: r.revenue == null ? null : Number(r.revenue),
                  }))}
                />
              </>
            )}
          </section>
          {data.frame && (
            <>
              <h2>Embedded dashboard · all markets</h2>
              <iframe
                title="Order revenue"
                src={data.frame.url}
                referrerPolicy="no-referrer"
              />
            </>
          )}
        </>
      )}
    </main>
  );
}
