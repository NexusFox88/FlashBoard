"use client";
import React, { useState } from "react";
import { Picker } from "./dashboard-parts";
import { SalesAnalytics } from "./sales-analytics";
import { Breakdown } from "./breakdown";
import { DrilldownDrawer } from "./drilldown-drawer";
import { CsvExport } from "./csv-export";

type Order = { id: string; market: string; amount: number };
type Snapshot = { scopeKey: string; orders: readonly Order[] };

// The server authorizes each request. Keys guard against displaying a stale response.
export function MultiTenantDashboard({
  scopeKey,
  snapshot,
  dark = false,
}: {
  scopeKey: string | null;
  snapshot: Snapshot | null;
  dark?: boolean;
}) {
  if (!scopeKey) return <p role="status">Sign in to view orders</p>;
  if (snapshot?.scopeKey !== scopeKey)
    return <p role="status">Waiting for authorized orders…</p>;
  return (
    <div className="fs-report" data-theme={dark ? "dark" : "light"}>
      <Orders key={scopeKey} orders={snapshot.orders} />
    </div>
  );
}
function Orders({ orders }: { orders: readonly Order[] }) {
  const [selected, filter] = useState("All");
  const byId = new Map<string, Order>();
  for (const row of orders) {
    const prev = byId.get(row.id);
    if (
      !row.id ||
      !row.market ||
      row.market === "All" ||
      !Number.isFinite(row.amount) ||
      (prev && (prev.market !== row.market || prev.amount !== row.amount))
    )
      return <p role="alert">Check order IDs, markets and amounts.</p>;
    byId.set(row.id, row);
  }
  const unique = [...byId.values()];
  const markets = [...new Set(unique.map((r) => r.market))];
  const market = markets.includes(selected) ? selected : "All";
  const rows = unique.filter((r) => market === "All" || r.market === market);
  return (
    <>
      <Picker
        label="Market"
        values={["All", ...markets]}
        selected={market}
        onPick={filter}
      />
      <div className="fs-pair">
        <SalesAnalytics orders={rows} />
        <Breakdown
          title="Revenue by market"
          unit="$"
          rows={[...new Set(rows.map((r) => r.market))].map((name) => ({
            name,
            value: rows.reduce(
              (n, r) => n + (r.market === name ? r.amount : 0),
              0,
            ),
          }))}
        />
      </div>
      <div className="fs-pair">
        <DrilldownDrawer
          key={market}
          label="Order amounts"
          unit="$"
          rows={rows.map((r) => ({ name: r.id, value: r.amount }))}
        />
        <CsvExport />
      </div>
    </>
  );
}
