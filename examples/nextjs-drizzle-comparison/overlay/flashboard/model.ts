import type { DashboardModel } from "@flash_board/sdk";
export const model = {
  dialect: "postgres",
  source: {
    schema: "public",
    table: "activity_logs",
    columns: ["id", "team_id", "user_id", "action"],
  },
  scope: ["team_id", "user_id"],
  grain: {
    kind: "rows",
    keys: ["id"],
  },
  dimensions: [
    {
      field: "action",
      label: "Action",
      type: "string",
      filterable: true,
    },
  ],
  metrics: [
    {
      id: "total",
      kind: "aggregate",
      op: "count",
      label: "Your activity",
    },
    {
      id: "categories",
      kind: "aggregate",
      op: "count_distinct",
      field: "action",
      label: "Actions",
    },
  ],
  charts: [
    {
      id: "volume",
      title: "Your activity",
      type: "metric",
      metric: "total",
    },
    {
      id: "categories",
      title: "Actions",
      type: "metric",
      metric: "categories",
    },
    {
      id: "breakdown",
      title: "Your activity by action",
      type: "bar",
      limit: 1000,
      dimension: "action",
      metric: "total",
    },
  ],
} satisfies DashboardModel;
