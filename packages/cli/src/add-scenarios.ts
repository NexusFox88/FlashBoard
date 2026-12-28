import type { DashboardInput } from "@flash_board/schema";
import { open } from "node:fs/promises";

const scenarios = {
  "ai-usage": {
    title: "AI usage",
    dimension: "model",
    label: "Model",
    categories: ["Atlas", "Forge"],
    field: "output_tokens",
    measure: "Output tokens",
    unit: "tokens",
    amounts: [16000, 8000, 12000, 6000, 90000],
  },
  "customer-analytics": {
    title: "Customer activity",
    dimension: "feature",
    label: "Feature",
    categories: ["Reports", "Exports"],
    field: "events",
    measure: "Feature events",
    unit: "events",
    amounts: [15, 4, 27, 8, 100],
  },
  revenue: {
    title: "Net revenue",
    dimension: "plan",
    label: "Plan",
    categories: ["Pro", "Team"],
    field: "net_usd",
    measure: "Net revenue (USD)",
    unit: "USD, including refunds as negative values",
    amounts: [600, 1200, -100, 1800, 7000],
  },
  "tenant-dashboard": {
    title: "Workspace activity",
    dimension: "project",
    label: "Project",
    categories: ["Editor", "Console"],
    field: "requests",
    measure: "Requests",
    unit: "requests",
    amounts: [500, 250, 750, 1000, 4000],
  },
};
export const scenarioNames = Object.keys(scenarios);
export function scenarioFor(target: string) {
  return Object.hasOwn(scenarios, target)
    ? scenarios[target as keyof typeof scenarios]
    : undefined;
}
type Scenario = (typeof scenarios)[keyof typeof scenarios];
export const columnsFor = ({ dimension, field }: Scenario) => [
  "id",
  "tenant_id",
  "day",
  dimension,
  field,
];
export function scenarioDashboard(
  s: Scenario,
  datasetId: string,
): DashboardInput {
  const { title, label, dimension, measure, field } = s;
  const metrics = [{ field, op: "sum" as const, as: field }];
  return {
    title,
    filters: [{ field: dimension, label, type: "text" }],
    charts: [
      {
        id: "total",
        title: measure,
        type: "metric",
        query: { datasetId, metrics },
      },
      {
        id: "daily",
        title: measure + " by day",
        type: "line",
        x: "day",
        y: field,
        query: {
          datasetId,
          metrics,
          dimensions: ["day"],
          orderBy: [{ field: "day", direction: "asc" }],
        },
      },
      {
        id: "breakdown",
        title: measure + " by " + label.toLowerCase(),
        type: "bar",
        x: dimension,
        y: field,
        query: { datasetId, metrics, dimensions: [dimension] },
      },
      {
        id: "details",
        title: "Daily totals",
        type: "table",
        query: {
          datasetId,
          dimensions: ["day", dimension],
          metrics,
          orderBy: [
            { field: "day", direction: "asc" },
            { field: dimension, direction: "asc" },
          ],
        },
      },
    ],
  };
}
export function demoSummary(s: Scenario) {
  const [a, b, c, d, e] = s.amounts;
  return `Sign in as Ada for ${a + b + c + d}, filter ${s.label} to ${s.categories[0]} for ${a + c}, then switch to Ben for ${e}. Values are ${s.unit}.`;
}

// Only the CLI's fixed scenario definitions provide identifiers. There is no
// user-supplied SQL or connection. Never open an existing file for writing.
export async function createScenarioSource(target: string, path: string) {
  const s = scenarioFor(target);
  if (!s) throw Error("Unknown demo");
  const { DatabaseSync } = await import("node:sqlite");
  await (await open(path, "wx", 0o644)).close();
  const db = new DatabaseSync(path);
  try {
    db.exec(
      `CREATE TABLE activity (id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL, day TEXT NOT NULL, ${s.dimension} TEXT NOT NULL, ${s.field} INTEGER NOT NULL)`,
    );
    const insert = db.prepare("INSERT INTO activity VALUES (?, ?, ?, ?, ?)");
    s.amounts.forEach((amount, i) =>
      insert.run(
        i + 1,
        i === 4 ? "beta" : "acme",
        i < 2 ? "2026-01-01" : "2026-01-02",
        s.categories[i % 2],
        amount,
      ),
    );
  } finally {
    db.close();
  }
}
