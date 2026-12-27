"use client";
import React, { useEffect, useState } from "react";
import { amount, Panel } from "../components/fb-panel";
import { Funnel, conversions } from "../components/funnel";
import { Cohort } from "../components/cohort";
import { KpiGrid } from "../components/kpi-grid";
import { ComparisonCard } from "../components/comparison-card";
import { SaasOverview } from "../components/saas-overview";
import { Breakdown } from "../components/breakdown";
import { SalesAnalytics } from "../components/sales-analytics";
import { DrilldownDrawer } from "../components/drilldown-drawer";
import { UsageAnalytics } from "../components/usage-analytics";
import { CsvExport } from "../components/csv-export";
import {
  orders,
  plans,
  months,
  receipts,
  steps,
  events,
  activity,
  requests,
  prices,
} from "./data";
import { meter } from "./meter";

export const titles = {
  "saas-revenue": "SaaS revenue",
  "product-analytics": "Product analytics",
  "ai-usage": "AI usage",
  "customer-portal": "Customer portal",
};
export type ReportId = keyof typeof titles;
function Picker({
  label,
  values,
  selected,
  onPick,
}: {
  label: string;
  values: string[];
  selected: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="fs-pick" role="group" aria-label={label}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={selected === v}
          onClick={() => onPick(v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
function Trend({
  title,
  labels,
  values,
}: {
  title: string;
  labels: string[];
  values: number[];
}) {
  const [index, point] = useState(values.length - 1);
  const max = Math.max(1, ...values);
  return (
    <Panel title={title} empty={!values.length}>
      <output className="fs-amount">
        {amount(values[index], "$")} <small>{labels[index]}</small>
      </output>
      <div className="fs-trend">
        {values.map((n, i) => (
          <button
            key={labels[i]}
            type="button"
            aria-label={labels[i] + " " + amount(n, "$")}
            aria-pressed={i === index}
            onClick={() => point(i)}
            onFocus={() => point(i)}
            onMouseEnter={() => point(i)}
          >
            <span style={{ height: (Math.max(0, n) * 76) / max + "%" }} />
            {labels[i]}
          </button>
        ))}
      </div>
      <details>
        <summary>View data table</summary>
        <table aria-label={title}>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">USD</th>
            </tr>
          </thead>
          <tbody>
            {labels.map((name, i) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{amount(values[i], "$")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Panel>
  );
}
function Revenue() {
  const [plan, pick] = useState("All");
  const invoices = receipts.filter((r) => plan === "All" || plan === r.plan);
  const values = months.map((_, i) =>
    invoices.reduce((n, r) => n + r.amounts[i], 0),
  );
  return (
    <>
      <Picker
        label="Plan"
        values={["All", ...receipts.map((r) => r.plan)]}
        selected={plan}
        onPick={pick}
      />
      <div className="fs-pair">
        <SaasOverview
          subscriptions={plans.filter((p) => plan === "All" || plan === p.plan)}
        />
        <ComparisonCard
          current={values.at(-1) ?? null}
          previous={values.at(-2) ?? null}
          label="Latest receipts"
          unit="$"
        />
      </div>
      <div className="fs-split">
        <Trend
          key={plan}
          title="Cash collected"
          values={values}
          labels={months}
        />
        <Breakdown
          title="Latest receipts by plan"
          rows={invoices.map((r) => ({
            name: r.plan,
            value: r.amounts.at(-1) ?? null,
          }))}
          unit="$"
        />
      </div>
      <p>
        Monthly recurring revenue uses active subscriptions. Cash collected uses
        paid receipts.
      </p>
    </>
  );
}
function Product() {
  const [period, pick] = useState("Jan 19");
  const cutoff = "2026-01-" + period.slice(-2);
  const stage = conversions(
    steps,
    events.filter((e) => e.at < cutoff),
  );
  return (
    <>
      <Picker
        label="Exclusive UTC cutoff"
        values={["Jan 12", "Jan 19", "Jan 26"]}
        selected={period}
        onPick={pick}
      />
      <KpiGrid
        rows={[
          { name: "Visitors", value: stage[0].count },
          { name: "Buyers", value: stage[2].count },
          { name: "Conversion", value: stage[2].total, unit: "%" },
        ]}
      />
      <div className="fs-pair">
        <Funnel steps={steps} events={events.filter((e) => e.at < cutoff)} />
        <Cohort events={activity} cutoff={cutoff} />
      </div>
      <p>
        Through midnight UTC, exclusive. Funnel and retention use separate event
        samples. A week still in progress is pending.
      </p>
    </>
  );
}
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function Usage() {
  const [model, pick] = useState("All");
  let rows;
  try {
    rows = meter(requests, prices).filter(
      (r) => model === "All" || r.model === model,
    );
  } catch {
    return (
      <p role="alert">
        Check request IDs, token counts and rates before computing totals.
      </p>
    );
  }
  const spend = rows.reduce((s, r) => s + r.cost, 0);
  const models = Object.keys(prices);
  return (
    <>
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
          <p>Input and output billed separately</p>
        </Panel>
      </div>
      <div className="fs-split">
        <Trend
          key={model}
          title="Daily spend"
          labels={days}
          values={days.map((d) =>
            rows.reduce((s, r) => s + (r.day === d ? r.cost : 0), 0),
          )}
        />
        <Breakdown
          title="Spend by model"
          rows={models
            .filter((n) => n === model || model === "All")
            .map((name) => ({
              name,
              value: rows.reduce(
                (n, r) => n + (r.model === name ? r.cost : 0),
                0,
              ),
            }))}
          unit="$"
        />
      </div>
      <p>
        One unit is one token. Fictional USD rates per million input / output
        tokens. Swift $2 / $8, Atlas $5 / $15. Duplicate deliveries count once.
      </p>
    </>
  );
}
function Portal() {
  const [account, pick] = useState("Ada");
  const [market, filter] = useState("All");
  const rows = orders.filter(
    (r) => r.account === account && (market === "All" || r.market === market),
  );
  return (
    <>
      <div className="fs-row">
        <Picker
          label="Sample account"
          values={["Ada", "Ben"]}
          selected={account}
          onPick={(v) => {
            pick(v);
            filter("All");
          }}
        />
        <Picker
          label="Market"
          values={["All", "US", "GB"]}
          selected={market}
          onPick={filter}
        />
      </div>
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
          key={account + market}
          label="Order amounts"
          unit="$"
          rows={rows.map((r) => ({ name: r.id, value: r.amount }))}
        />
        <CsvExport />
      </div>
      <p>
        Public sample data. Switching accounts here only changes the display.
        The signed-in example checks access on the server.
      </p>
    </>
  );
}
export function Report({ id }: { id: ReportId }) {
  const [ready, enable] = useState(false);
  useEffect(() => enable(true), []);
  const [dark, set] = useState(false);
  const Content = {
    "saas-revenue": Revenue,
    "product-analytics": Product,
    "ai-usage": Usage,
    "customer-portal": Portal,
  }[id];
  return (
    <fieldset
      disabled={!ready}
      className="fs-report"
      data-theme={dark ? "dark" : "light"}
    >
      <div className="fs-top">
        <strong>
          <svg width="24" height="24" aria-hidden="true" viewBox="0 0 24 24">
            <path
              fill="currentColor"
              d="M1 19 7 5h4L5 19zm7 0 6-14h4l-6 14zm7 0 6-14h3l-6 14z"
            />
          </svg>
          {titles[id]}
        </strong>
        <button type="button" aria-pressed={dark} onClick={() => set(!dark)}>
          Dark mode
        </button>
      </div>
      <Content />
    </fieldset>
  );
}
