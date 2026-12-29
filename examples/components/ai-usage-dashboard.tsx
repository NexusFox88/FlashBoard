"use client";
import React, { useState } from "react";
import { Picker, Trend } from "./dashboard-parts";
import { amount, Panel } from "./fb-panel";
import { Breakdown } from "./breakdown";
import { UsageAnalytics } from "./usage-analytics";
import { meter } from "./meter.js";

export function AIUsageDashboard({
  requests,
  prices,
  dark = false,
}: {
  requests: Parameters<typeof meter>[0];
  prices: Parameters<typeof meter>[1];
  dark?: boolean;
}) {
  const [selected, pick] = useState("All");
  let all;
  try {
    all = meter(requests, prices);
  } catch {
    return (
      <p role="alert">
        Check request IDs, days, token counts and rates before computing totals.
      </p>
    );
  }
  if (!all.length) return <p role="status">No requests yet</p>;
  const days = [...new Set(all.map((r) => r.day))];
  const models = [...new Set(all.map((r) => r.model))];
  const model = models.includes(selected) ? selected : "All";
  const rows = all.filter((r) => model === "All" || r.model === model);
  const spend = rows.reduce((s, r) => s + r.cost, 0);
  if (!Number.isFinite(spend))
    return <p role="alert">Check rates and token counts.</p>;
  const totals = new Map<string, number>();
  const byModel = new Map<string, number>();
  let input = 0,
    output = 0;
  for (const r of rows) {
    input += r.input;
    output += r.output;
    totals.set(r.day, (totals.get(r.day) ?? 0) + r.cost);
    byModel.set(r.model, (byModel.get(r.model) ?? 0) + r.cost);
  }
  return (
    <div className="fs-report" data-theme={dark ? "dark" : "light"}>
      <Picker
        label="Model"
        values={["All", ...models]}
        selected={model}
        onPick={pick}
      />
      <div className="fs-pair">
        <UsageAnalytics requests={rows} />
        <Panel title="Estimated cost">
          <div className="fs-amount">{amount(spend, "$")}</div>
          <p>
            {amount(input)} input · {amount(output)} output tokens
          </p>
        </Panel>
      </div>
      <div className="fs-split">
        <Trend
          key={JSON.stringify([model, days])}
          title="Daily spend"
          labels={days}
          values={days.map((d) => totals.get(d) ?? 0)}
        />
        <Breakdown
          title="Spend by model"
          rows={models
            .filter((n) => n === model || model === "All")
            .map((name) => ({
              name,
              value: byModel.get(name) ?? 0,
            }))}
          unit="$"
        />
      </div>
    </div>
  );
}
