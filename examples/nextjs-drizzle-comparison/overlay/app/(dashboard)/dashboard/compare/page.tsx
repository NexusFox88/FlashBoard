"use client";
import { useState, useEffect } from "react";
type Rows = { total: number; groups: number; actions: [string, number][] };
function Tile({
  engine,
  action,
  round,
}: {
  engine: "flashboard" | "cube";
  action: string;
  round: number;
}) {
  const [row, update] = useState<Rows | null>(null);
  const [status, state] = useState("Loading");
  useEffect(() => {
    const controller = new AbortController();
    update(null);
    state("Loading");
    fetch("/api/" + engine, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        action
          ? { filters: [{ field: "action", op: "eq", value: action }] }
          : {},
      ),
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const x = await r.json();
        if (controller.signal.aborted) return;
        const c = x.charts;
        update(
          c
            ? {
                total: +c[0].data.rows[0].total,
                groups: +c[1].data.rows[0].categories,
                actions: c[2].data.rows.map((m: any) => [m.action, +m.total]),
              }
            : {
                total: +x.summary[0]["Activity.total"],
                groups: +x.summary[0]["Activity.categories"],
                actions: x.breakdown.map((m: any) => [
                  m["Activity.action"],
                  +m["Activity.total"],
                ]),
              },
        );
        state("Ready");
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          update(null);
          state("Denied " + err.message);
        }
      });
    return () => controller.abort();
  }, [engine, action, round]);
  return (
    <section
      data-engine={engine}
      style={{
        flex: "1 1 230px",
        padding: 20,
        background: "white",
        border: "1px solid #d5dce5",
        borderRadius: 12,
      }}
    >
      <h2>{engine === "cube" ? "Drizzle Cube" : "FlashBoard"}</h2>
      {!row ? (
        <p role="status">{status}</p>
      ) : (
        <>
          <strong style={{ fontSize: 32, marginRight: 5 }}>{row.total}</strong>{" "}
          {row.total === 1 ? "event" : "events"} · {row.groups}{" "}
          {row.groups === 1 ? "action" : "actions"}
          {row.actions
            .sort((a, b) => b[1] - a[1])
            .map(([label, n]) => (
              <div key={label} style={{ marginTop: 14 }}>
                <span style={{ float: "right" }}>{n}</span>
                {label.slice(0, 1) +
                  label.slice(1).toLowerCase().replaceAll("_", " ")}
                <div
                  style={{
                    height: 8,
                    background: "#2050ab",
                    marginTop: 4,
                    width: (100 * n) / Math.max(row.total, 1) + "%",
                  }}
                />
              </div>
            ))}
        </>
      )}
    </section>
  );
}
export default function Page() {
  const [action, set] = useState(""),
    [round, refresh] = useState(0);
  return (
    <main style={{ padding: 20, flex: 1, minWidth: 0 }}>
      <h1 style={{ fontSize: 22, fontWeight: 600 }}>Your activity</h1>
      <div
        style={{ display: "flex", gap: 14, margin: "14px 0", flexWrap: "wrap" }}
      >
        <button
          aria-pressed={!action}
          style={{
            color: !action ? "#1241a7" : "inherit",
            fontWeight: !action ? 600 : 400,
          }}
          onClick={() => set("")}
        >
          All events
        </button>
        <button
          aria-pressed={!!action}
          style={{
            color: action ? "#1241a7" : "inherit",
            fontWeight: action ? 600 : 400,
          }}
          onClick={() => set("SIGN_IN")}
        >
          Sign-ins
        </button>
        <button onClick={() => refresh((v) => v + 1)}>Refresh</button>
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <Tile engine="flashboard" action={action} round={round} />
        <Tile engine="cube" action={action} round={round} />
      </div>
    </main>
  );
}
