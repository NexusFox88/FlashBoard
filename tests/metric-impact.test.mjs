import test from "node:test";
import assert from "node:assert/strict";
import { metricImpact } from "../apps/server/dist/releases.js";

test("G12 metric impact follows ratios and calculations across old and new charts, excluding unrelated counts", () => {
  const metrics = [
    {
      id: "adjusted",
      kind: "calculation",
      left: { metric: "aov" },
      right: { value: 10 },
    },
    { id: "aov", kind: "ratio", numerator: "revenue", denominator: "orders" },
    { id: "orders", kind: "aggregate", op: "count" },
    { id: "revenue", kind: "aggregate", field: "gross" },
  ];
  const chart = (id, metric) => ({
    id,
    query: { semantic: { viewId: "sales", metrics: [metric] } },
  });
  const before = {
    semanticViews: [{ id: "sales", metrics }],
    dashboards: [
      {
        id: "board",
        charts: [
          chart("sales", "revenue"),
          chart("avg", "aov"),
          chart("count", "orders"),
          chart("old", "adjusted"),
        ],
      },
    ],
  };
  const after = structuredClone(before);
  const draft = { input: { assets: [{ kind: "semanticView", id: "sales" }] } };
  assert.deepEqual(metricImpact(before, after, draft), []);
  after.semanticViews[0].metrics[3].field = "net";
  after.dashboards[0].charts[3].id = "new";
  assert.deepEqual(
    metricImpact(before, after, draft)
      .map((x) => x.chartId)
      .sort(),
    ["avg", "new", "old", "sales"],
  );
});
