"use client";
import React, { useEffect, useRef, useState } from "react";
import { mode, title } from "./mode.mjs";

async function post(action, country = false, signal) {
  const response = await fetch(
    "/api/flashboard?action=" + action + (country ? "&country=US" : ""),
    { method: "POST", cache: "no-store", signal },
  );
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "Sign in to view analytics."
        : response.status === 403
          ? "Access denied."
          : "Analytics unavailable.",
    );
  return response.json();
}
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});
function Revenue({ rows, us }) {
  const amounts = rows.filter((row) => row.revenue != null);
  const total = amounts.reduce((n, row) => n + Number(row.revenue), 0);
  const peak = Math.max(1, ...amounts.map((r) => Math.abs(Number(r.revenue))));
  return (
    <div
      style={{
        padding: "28px 0",
        marginTop: 20,
        borderTop: "1px solid #dce2e9",
      }}
    >
      <div>Total revenue · {us ? "United States" : "All countries"}</div>
      <strong
        style={{
          fontSize: 52,
          letterSpacing: "-.045em",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {amounts.length ? dollars.format(total) : "—"}
      </strong>
      <figure
        aria-label="Revenue by country"
        style={{ margin: "24px 0 4px", maxWidth: 760 }}
      >
        {amounts.map(({ country, revenue }) => (
          <div
            key={country}
            style={{
              display: "grid",
              gridTemplateColumns: "3em 1fr 6em",
              alignItems: "center",
              gap: 12,
              marginBottom: 18,
            }}
          >
            <span>{country}</span>
            <div style={{ height: 15, borderRadius: 4, background: "#f0f4f9" }}>
              <div
                style={{
                  background: country === "US" ? "#175cce" : "#009995",
                  width: (Math.abs(Number(revenue)) / peak) * 100 + "%",
                  height: "100%",
                  borderRadius: 4,
                }}
              />
            </div>
            <span
              style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}
            >
              {dollars.format(revenue)}
            </span>
          </div>
        ))}
      </figure>
    </div>
  );
}
export default function Analytics() {
  const [preview, setPreview] = useState(false),
    [data, setData] = useState(null),
    [message, setMessage] = useState("Loading…"),
    [us, setUs] = useState(false),
    [busy, setBusy] = useState(true);
  const pending = useRef(null);
  async function load(action = "data", country = false) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setBusy(true);
    setMessage("Loading…");
    setData(null);
    setUs(country);
    try {
      if (action !== "data") await post(action, false, signal);
      const result = await post("data", country, signal);
      if (!signal.aborted) {
        setData(result);
        setMessage("");
      }
    } catch (e) {
      if (!signal.aborted) setMessage(e.message);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const status = new AbortController();
    post("status", false, status.signal)
      .then((r) => setPreview(r.preview))
      .catch(() => {});
    load();
    const restore = (event) => {
      if (event.persisted) load();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      status.abort();
      pending.current?.abort();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  const button = (action, label, country = false) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => load(action, country)}
      style={{
        border: "1px solid #cbd5e1",
        borderRadius: 7,
        background: "white",
        color: "#16385c",
        font: "inherit",
        padding: "8px 14px",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );
  return (
    <section
      aria-label="Customer analytics"
      style={{
        font: "16px/1.55 system-ui",
        color: "#172c42",
        background: "white",
        margin: "4vh auto",
        padding: 24,
        maxWidth: 1080,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 16,
        }}
      >
        <h1 style={{ fontSize: 28, letterSpacing: "-.04em", margin: 0 }}>
          {title}
        </h1>
        {preview && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <small>Sample accounts</small>
            {button("Ada", "Ada · Acme")}
            {button("Ben", "Ben · Beta")}
            {button("logout", "Sign out")}
          </div>
        )}
      </header>
      <p role="status">{message}</p>
      {data &&
        (mode === "dashboard" ? (
          <iframe
            key={data.expiresAt}
            src={data.url}
            title={title === "Order revenue" ? "Orders" : title}
            referrerPolicy="no-referrer"
            style={{ width: "100%", height: "76vh", border: 0 }}
          />
        ) : (
          <div>
            {button("data", us ? "All countries" : "United States", !us)}
            {mode === "analytics-api" ? (
              <pre>{JSON.stringify(data, null, 2)}</pre>
            ) : (
              <Revenue rows={data.rows} us={us} />
            )}
          </div>
        ))}
    </section>
  );
}
