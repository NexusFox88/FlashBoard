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
            <output>
              {usd(
                data.rows.reduce((total, r) => total + Number(r.revenue), 0),
              )}
            </output>
            <ResultSwitch
              label="Revenue by country"
              dimension="Country"
              metric="Revenue"
              format={usd}
              rows={data.rows.map((r) => ({
                name: r.country,
                value: Number(r.revenue),
              }))}
            />
          </section>
          {data.frame && (
            <>
              <h2>Embedded dashboard</h2>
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
