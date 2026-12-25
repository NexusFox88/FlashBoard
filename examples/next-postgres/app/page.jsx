"use client";
import { useState } from "react";
import { createClient } from "@flash_board/client";
import { ResultSwitch } from "./ResultSwitch";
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
  async function changeCountry(country) {
    if (!data || busy || country === data.country) return;
    setBusy(true);
    setData({ ...data, country, rows: null });
    try {
      const rows = await data.load(country);
      setData({ ...data, country, rows });
    } catch {
      setData(null);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function select(account) {
    setData(null);
    setBusy(true);
    setError(false);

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
      const client = createClient({
        baseUrl: viewer.baseUrl,
        token: viewer.token,
      });
      async function load(country) {
        const { rows } = await client.queryAnalytics(viewer.dashboardId, {
          ...(country
            ? { filters: [{ field: "country", op: "eq", value: country }] }
            : {}),
          viewId: viewer.viewId,
          metrics: ["revenue"],
          dimensions: ["country"],
          orderBy: [{ field: "country", direction: "asc" }],
        });
        return rows;
      }
      setData({ account, frame, load, country: "", rows: await load("") });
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
      {busy && <p role="status">Loading report…</p>}
      {error && (
        <p role="alert">
          Session unavailable. Restart the sample and try again.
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
            {data.rows && (
              <>
                <output>
                  {usd(
                    data.rows.reduce(
                      (total, r) => total + Number(r.revenue),
                      0,
                    ),
                  )}
                </output>
                <ResultSwitch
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
