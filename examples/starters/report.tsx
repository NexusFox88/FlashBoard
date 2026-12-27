"use client";
import React, { useEffect, useState } from "react";
import { Picker, Trend } from "../components/dashboard-parts";
import { AIUsageDashboard } from "../components/ai-usage-dashboard";
import { MultiTenantDashboard } from "../components/multi-tenant-dashboard";
import { Funnel, conversions } from "../components/funnel";
import { Cohort } from "../components/cohort";
import { KpiGrid } from "../components/kpi-grid";
import { ComparisonCard } from "../components/comparison-card";
import { SaasOverview } from "../components/saas-overview";
import { Breakdown } from "../components/breakdown";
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
export const titles = {
  "saas-revenue": "SaaS revenue",
  "product-analytics": "Product analytics",
  "ai-usage": "AI usage",
  "customer-portal": "Customer portal",
};
export type ReportId = keyof typeof titles;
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
function Usage({ dark }: { dark: boolean }) {
  return (
    <>
      <AIUsageDashboard requests={requests} prices={prices} dark={dark} />
      <p>
        One unit is one token. Fictional USD rates per million input / output
        tokens. Swift $2 / $8, Atlas $5 / $15. Duplicate deliveries count once.
      </p>
    </>
  );
}
function Portal({ dark }: { dark: boolean }) {
  const [account, pick] = useState("Ada");
  const [paused, pause] = useState(false);
  const [signed, sign] = useState(true);
  const [loaded, load] = useState("Ada");
  return (
    <>
      <div className="fs-row">
        <Picker
          label="Sample account"
          values={["Ada", "Ben"]}
          selected={account}
          onPick={(v) => {
            pick(v);
            if (!paused) load(v);
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={paused}
            onChange={(e) => {
              pause(e.target.checked);
              if (!e.target.checked) load(account);
            }}
          />{" "}
          Pause responses
        </label>
        <button
          type="button"
          onClick={() => {
            sign(!signed);
            load(account);
          }}
        >
          {signed ? "Sign out" : "Sign in"}
        </button>
      </div>
      <MultiTenantDashboard
        dark={dark}
        scopeKey={signed ? account : null}
        snapshot={
          signed
            ? {
                scopeKey: loaded,
                orders: orders.filter((r) => r.account === loaded),
              }
            : null
        }
      />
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
      <Content dark={dark} />
    </fieldset>
  );
}
