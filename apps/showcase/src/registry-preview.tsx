import React, { useState } from "react";

import { RevenueCard } from "../../../examples/components/revenue-card";
import { ComparisonCard } from "../../../examples/components/comparison-card";
import { KpiGrid } from "../../../examples/components/kpi-grid";

import { Breakdown } from "../../../examples/components/breakdown";
import { DateRange } from "../../../examples/components/date-range";
import {
  ComparisonPicker,
  type Comparison,
} from "../../../examples/components/comparison-picker";
import { DimensionFilter } from "../../../examples/components/dimension-filter";
import { DrilldownDrawer } from "../../../examples/components/drilldown-drawer";
import { MetricExplanation } from "../../../examples/components/metric-explanation";
import { CsvExport } from "../../../examples/components/csv-export";
import { Funnel } from "../../../examples/components/funnel";
import { Cohort } from "../../../examples/components/cohort";
import { SaasOverview } from "../../../examples/components/saas-overview";
import { SalesAnalytics } from "../../../examples/components/sales-analytics";
import { CustomerActivity } from "../../../examples/components/customer-activity";
import { UsageAnalytics } from "../../../examples/components/usage-analytics";
import type { Entry } from "./registry";
const TimeSeries = React.lazy(() =>
  import("../../../examples/components/time-series").then((m) => ({
    default: m.TimeSeries,
  })),
);
const TaskAnalytics = React.lazy(() =>
  import("../../../examples/task-analytics/task-analytics").then((m) => ({
    default: m.TaskAnalytics,
  })),
);
const ResultSwitch = React.lazy(() =>
  import("../../../examples/next-postgres/app/result-switch").then((m) => ({
    default: m.ResultSwitch,
  })),
);
export default function Preview({
  entry,
  state,
  dark,
  retry,
}: {
  entry: Entry;
  state: string;
  dark: boolean;
  retry: () => void;
}) {
  const [market, pick] = useState<string | null>(
    state === "Null" ? null : "US",
  );
  const [compare, baseline] = useState<Comparison>(
    state === "Zero" || state === "Null" ? "none" : "period",
  );
  const [dates, apply] = useState<{ start: string; end: string }>();
  const [id, , , , , data] = entry;
  const zero = state === "Zero",
    missing = state === "Null";
  const value = (n: number) => (zero ? 0 : missing ? null : n);
  const map = <T extends { value: number }>(rows: readonly T[]) =>
    rows.map((r) => ({ ...r, value: value(r.value) }));
  if (state === "Loading") return <p role="status">Loading…</p>;
  if (state === "Empty") return <p role="status">No data available.</p>;
  if (state === "Error")
    return (
      <p role="alert">
        Could not load data.{" "}
        <button className="lib-link" onClick={retry}>
          Retry
        </button>
      </p>
    );
  switch (id) {
    case "revenue-card":
      return <RevenueCard {...data} value={value(data.value)} />;
    case "comparison-card":
      return <ComparisonCard {...data} previous={value(data.previous)} />;
    case "kpi-grid":
      return <KpiGrid rows={map(data.rows)} />;
    case "time-series":
      return (
        <TimeSeries
          {...data}
          rows={data.rows.map((r, i) =>
            i === 3 ? { ...r, value: value(r.value) } : r,
          )}
        />
      );
    case "breakdown":
      return <Breakdown {...data} rows={map(data.rows)} />;
    case "result-switch":
      return <ResultSwitch {...data} rows={map(data.rows)} />;
    case "task-analytics":
      return (
        <TaskAnalytics
          dark={dark}
          tasks={
            zero
              ? []
              : missing
                ? data.tasks.map((t) => ({ ...t, assignedTo: null }))
                : data.tasks
          }
        />
      );
    case "customer-activity":
      return (
        <CustomerActivity
          {...data}
          tasks={
            zero
              ? []
              : missing
                ? data.tasks.map((t) => ({ ...t, assignedTo: null }))
                : data.tasks
          }
        />
      );
    case "funnel":
      return (
        <Funnel
          {...data}
          events={
            missing
              ? data.events.slice(-2, -1)
              : zero
                ? data.events.slice(0, 1)
                : data.events
          }
        />
      );
    case "cohort":
      return (
        <Cohort
          {...data}
          events={zero ? data.events.slice(0, 3) : data.events}
          cutoff={missing ? "2026-01-13" : data.cutoff}
        />
      );
    case "usage-analytics":
      return (
        <UsageAnalytics
          requests={data.requests.map((r) => ({ ...r, units: value(r.units) }))}
        />
      );
    case "sales-analytics":
      return (
        <SalesAnalytics
          orders={data.orders.map((r) => ({ ...r, amount: value(r.amount) }))}
        />
      );
    case "saas-overview":
      return (
        <SaasOverview
          subscriptions={data.subscriptions.map((r) => ({
            ...r,
            price: value(r.price),
          }))}
        />
      );
    case "date-range":
      return (
        <>
          <DateRange
            {...(dates ??
              (missing
                ? { start: "", end: "" }
                : zero
                  ? { ...data, end: data.start }
                  : data))}
            onApply={apply}
          />
          {dates && (
            <output>
              {dates.start} – {dates.end}
            </output>
          )}
        </>
      );
    case "dimension-filter":
      return (
        <DimensionFilter
          {...data}
          options={zero ? [] : data.options}
          value={market}
          onChange={pick}
        />
      );
    case "comparison-picker":
      return <ComparisonPicker value={compare} onChange={baseline} />;
    case "metric-explanation":
      return (
        <MetricExplanation
          label={data.label}
          description={
            missing
              ? undefined
              : zero
                ? "No paid orders in this period."
                : data.description
          }
        />
      );
    case "drilldown-drawer":
      return (
        <DrilldownDrawer
          {...data}
          rows={missing ? undefined : map(data.rows)}
        />
      );
    case "csv-export":
      return (
        <CsvExport
          allowed={!zero && !missing}
          onExport={async () => {
            throw new Error("Demo has no export grant");
          }}
        />
      );
  }
}
