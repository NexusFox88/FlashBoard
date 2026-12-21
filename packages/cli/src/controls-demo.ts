import type { DashboardInput } from "@flash_board/schema";

// The control changes only the comparison. Two deliberately fixed charts
// let the user inspect whether an update caused unnecessary queries.
export function controlsDashboard(datasetId: string): DashboardInput {
  const range = {
    kind: "absolute" as const,
    start: "2026-03-10",
    end: "2026-03-11",
  };
  const baseline = {
    kind: "absolute" as const,
    start: "2026-02-10",
    end: "2026-02-11",
  };
  const metrics = [{ op: "sum" as const, field: "amount", as: "revenue" }];
  return {
    title: "Market revenue",
    description: "Alpha · USD · Synthetic sales",
    filters: [
      {
        field: "market",
        label: "Market",
        type: "text",
        targets: [{ chartId: "trend", field: "market" }],
      },
    ],
    dateFilters: [
      {
        id: "window",
        label: "Compare dates",
        defaultRange: range,
        comparison: { baseline },
        targets: [{ chartId: "trend", field: "day", type: "date" }],
      },
    ],
    charts: [
      {
        id: "trend",
        title: "Daily revenue",
        type: "bar",
        x: "period",
        series: [
          { field: "revenue", label: "March" },
          { field: "revenue__previous", label: "February" },
        ],
        query: {
          datasetId,
          metrics,
          timeDimensions: [{ field: "day", grain: "day", as: "period" }],
          comparison: {
            range: { field: "day", type: "date", range },
            baseline,
            timeAlignment: "position",
          },
          orderBy: [
            { field: "period", direction: "asc", nulls: "last" },
            { field: "period__previous", direction: "asc", nulls: "last" },
          ],
        },
      },
      {
        id: "fixed",
        title: "US revenue · all dates",
        type: "metric",
        y: "revenue",
        query: {
          datasetId,
          metrics,
          filters: [{ field: "market", op: "eq", value: "US" }],
        },
      },
      {
        id: "orders",
        layout: { span: 12 },
        title: "Order details · all markets",
        type: "table",
        query: {
          datasetId,
          dimensions: ["id", "day", "market", "amount"],
          orderBy: [{ field: "id", direction: "asc" }],
        },
      },
    ],
  };
}
