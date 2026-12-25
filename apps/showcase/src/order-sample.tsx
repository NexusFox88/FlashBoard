import React, { useEffect, useMemo, useState } from "react";
import { DashboardView, type DashboardClient } from "@flash_board/react";
import type { Dashboard } from "@flash_board/schema";

// Public, synthetic copy of the five rows in the released CLI demo.
// The downloadable host enforces isolation on the service, never in this UI.
const orders = [
  { id: 1, tenant: "acme", country: "US", revenue: 1200 },
  { id: 2, tenant: "acme", country: "GB", revenue: 800 },
  { id: 3, tenant: "acme", country: "US", revenue: 1400 },
  { id: 4, tenant: "acme", country: "GB", revenue: 600 },
  { id: 5, tenant: "beta", country: "US", revenue: 9000 },
];
const dashboard: Dashboard = {
  id: "sample-orders",
  title: "Revenue overview",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  charts: [
    {
      id: "countries",
      title: "Revenue by country",
      type: "bar",
      x: "country",
      y: "revenue",
      query: {
        datasetId: "sample",
        dimensions: ["country"],
        metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
      },
    },
  ],
};
export function OrderSample({ single }: { single: boolean }) {
  // SSR arrives before the interactive chunk on slow connections.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [tenant, pick] = useState("acme");
  const [us, filter] = useState(false);
  const rows = useMemo(
    () =>
      orders.filter((r) => r.tenant === tenant && (!us || r.country === "US")),
    [tenant, us],
  );
  const total = rows.reduce((sum, r) => sum + r.revenue, 0);
  const client = useMemo<DashboardClient>(
    () => ({
      async queryChart() {
        const groups = new Map<string, number>();
        for (const row of rows)
          groups.set(row.country, (groups.get(row.country) ?? 0) + row.revenue);
        return {
          columns: ["country", "revenue"],
          rows: [...groups].map(([country, revenue]) => ({ country, revenue })),
          rowCount: groups.size,
          truncated: false,
        };
      },
    }),
    [rows],
  );
  const csv =
    [
      "id,tenant_id,country,revenue",
      ...rows.map((r) => [r.id, r.tenant, r.country, r.revenue].join(",")),
    ].join("\r\n") + "\r\n";
  return (
    <div className="order-sample">
      <div className="order-controls">
        <div role="group" aria-label="Sample workspace">
          {["acme", "beta"].map((t) => (
            <button
              type="button"
              key={t}
              disabled={!ready}
              aria-pressed={tenant === t}
              onClick={() => {
                pick(t);
                filter(false);
              }}
            >
              {t === "acme" ? "Acme" : "Beta"}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            disabled={!ready}
            checked={us}
            onChange={(e) => filter(e.target.checked)}
          />{" "}
          US only
        </label>
        {!single && (
          <a
            download={tenant + "-orders.csv"}
            href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
          >
            Export CSV ↓
          </a>
        )}
      </div>
      <div className="order-amount" aria-live="polite">
        <strong>
          {total.toLocaleString("en-US", {
            style: "currency",
            currency: "USD",
            maximumFractionDigits: 0,
          })}
        </strong>
        <span>
          {rows.length} {rows.length === 1 ? "order" : "orders"} ·{" "}
          {tenant === "acme" ? "Acme" : "Beta"}
        </span>
      </div>
      {single ? (
        <DashboardView
          key={tenant + us}
          dashboard={dashboard}
          client={client}
          single
        />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Tenant</th>
              <th>Country</th>
              <th>Revenue</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>#{r.id}</td>
                <td>{r.tenant}</td>
                <td>{r.country}</td>
                <td>${r.revenue.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
