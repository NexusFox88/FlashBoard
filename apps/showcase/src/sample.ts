import type { Dashboard, QueryResult } from "@flash_board/schema";
import type { DashboardClient } from "@flash_board/react";
const months = [
  "2026-01",
  "2026-02",
  "2026-03",
  "2026-04",
  "2026-05",
  "2026-06",
];
export const identifiers = ["US", "UK", "DE", "JP"];
export const ranges = ["Jan – Jun 2026", "Jan – Mar 2026", "Apr – Jun 2026"];
export const orders = months.flatMap((month, m) =>
  identifiers.map((country, c) => ({
    month,
    country,
    revenue: [12400, 8300, 6700, 4800][c] + m * [2100, 1200, 900, 1600][c],
    orders: [104, 82, 63, 46][c] + m * [12, 8, 7, 9][c],
  })),
);
const query = {
  datasetId: "sample-sales",
  metrics: [{ op: "sum" as const, field: "revenue", as: "revenue" }],
};
export const dashboard: Dashboard = {
  id: "sample-revenue",
  title: "Sales overview",
  description: "January — June 2026 · Sample commerce data · USD",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  filters: [
    { field: "country", label: "Country · try US", type: "text", op: "eq" },
  ],
  charts: [
    {
      id: "revenue",
      title: "Revenue · USD",
      type: "metric",
      query,
      y: "revenue",
      layout: { span: 4 },
    },
    {
      id: "orders",
      title: "Orders",
      type: "metric",
      query: {
        ...query,
        metrics: [{ op: "sum", field: "orders", as: "orders" }],
      },
      y: "orders",
      layout: { span: 4 },
    },
    {
      id: "markets",
      title: "Active markets",
      type: "metric",
      query: {
        ...query,
        metrics: [{ op: "count_distinct", field: "country", as: "markets" }],
      },
      y: "markets",
      layout: { span: 4 },
    },
    {
      id: "trend",
      title: "Monthly revenue",
      type: "line",
      query: {
        ...query,
        dimensions: ["month"],
        orderBy: [{ field: "month", direction: "asc" }],
      },
      x: "month",
      y: "revenue",
      layout: { span: 8 },
    },
    {
      id: "market",
      title: "Where revenue comes from",
      type: "bar",
      query: {
        ...query,
        dimensions: ["country"],
        orderBy: [{ field: "revenue", direction: "desc" }],
      },
      x: "country",
      y: "revenue",
      layout: { span: 4 },
    },
  ],
};
// This adapter serves only the fixed public sample. It is not a database connector or authorization implementation.
export function clientForRange(range: number): DashboardClient {
  const visible = orders.filter(({ month }) =>
    range === 1 ? month < "2026-04" : range === 2 ? month >= "2026-04" : true,
  );
  return {
    async queryChart(id, chartId, filters = []) {
      if (
        id !== dashboard.id ||
        !dashboard.charts.some((c) => c.id === chartId)
      )
        throw new Error("Unknown sample chart");
      let rows = visible;
      for (const filter of filters) {
        if (
          filter.field !== "country" ||
          filter.op !== "eq" ||
          typeof filter.value !== "string"
        )
          throw new Error("Unsupported sample filter");
        rows = rows.filter((row) => row.country === filter.value);
      }
      const sum = (key: "revenue" | "orders") =>
        rows.reduce((total, row) => total + row[key], 0);
      let result: Record<string, unknown>[];
      let columns: string[];
      if (chartId === "revenue" || chartId === "orders") {
        columns = [chartId];
        result = [{ [chartId]: sum(chartId) }];
      } else if (chartId === "markets") {
        columns = ["markets"];
        result = [{ markets: new Set(rows.map((r) => r.country)).size }];
      } else {
        const dimension = chartId === "trend" ? "month" : "country";
        const totals = new Map<string, number>();
        for (const row of rows)
          totals.set(
            row[dimension],
            (totals.get(row[dimension]) ?? 0) + row.revenue,
          );
        columns = [dimension, "revenue"];
        result = [...totals].map(([key, revenue]) => ({
          [dimension]: key,
          revenue,
        }));
        result.sort((a, b) =>
          chartId === "trend"
            ? String(a.month).localeCompare(String(b.month))
            : Number(b.revenue) - Number(a.revenue),
        );
      }
      return {
        columns,
        rows: result,
        rowCount: result.length,
        truncated: false,
      } satisfies QueryResult;
    },
  };
}
export const sampleClient = clientForRange(0);
