import test from "node:test";
import assert from "node:assert/strict";
import {
  querySchema,
  queryOutputFields,
  type Query,
} from "@flash_board/schema";

const query: Query = {
  datasetId: "orders",
  metrics: [{ op: "sum", field: "amount", as: "revenue" }],
  timeDimensions: [{ field: "created_at", grain: "day", as: "day" }],
  timeRange: {
    field: "created_at",
    type: "timestamp",
    range: { kind: "absolute", start: "2026-03-01", end: "2026-04-01" },
  },
  timeSeries: { fill: "calendar" },
  windowMetrics: [{ op: "running_sum", field: "revenue", as: "cumulative" }],
};
test("window contracts reject unsafe rollups, ambiguous frames and alias collisions", () => {
  assert.deepEqual(queryOutputFields(querySchema.parse(query), []), [
    "day",
    "revenue",
    "cumulative",
    "day__missing",
  ]);
  for (const bad of [
    { ...query, timeSeries: undefined },
    {
      ...query,
      windowMetrics: [
        {
          op: "moving_average",
          field: "revenue",
          as: "average",
          periods: 2,
          minPeriods: 3,
        },
      ],
    },
    {
      ...query,
      windowMetrics: [
        { op: "moving_average", field: "revenue", as: "average", periods: 0 },
      ],
    },
    {
      ...query,
      windowMetrics: [{ op: "running_sum", field: "revenue", as: "day" }],
    },
    {
      ...query,
      windowMetrics: [{ op: "running_sum", field: "revenue", as: "revenue" }],
    },
    {
      ...query,
      windowMetrics: [
        ...query.windowMetrics!,
        { op: "moving_average", field: "cumulative", as: "nested", periods: 2 },
      ],
    },
    ...["avg", "count_distinct", "min", "max"].map((op) => ({
      ...query,
      metrics: [{ op, field: "amount", as: "revenue" }],
    })),
  ])
    assert.equal(querySchema.safeParse(bad).success, false);
  assert.equal(
    querySchema.safeParse({
      ...query,
      metrics: [{ op: "count_distinct", field: "amount", as: "revenue" }],
      windowMetrics: [
        { op: "moving_average", field: "revenue", as: "average", periods: 7 },
      ],
    }).success,
    true,
  );
});
