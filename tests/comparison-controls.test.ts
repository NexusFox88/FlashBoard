import test from "node:test";
import assert from "node:assert/strict";
import {
  dashboardInputSchema,
  applyDateFilters,
  defaultDateFilterValue,
  type DashboardInput,
  type DateFilterValues,
} from "@flash_board/schema";

const range = {
  kind: "absolute" as const,
  start: "2026-03-01",
  end: "2026-04-01",
};
const dashboard: DashboardInput = {
  title: "Comparison",
  charts: [
    {
      id: "chart",
      title: "Revenue",
      type: "metric",
      query: {
        datasetId: "source",
        metrics: [{ op: "sum", field: "amount", as: "revenue" }],
        comparison: {
          range: { field: "day", type: "timestamp", range },
          baseline: "previous_period",
        },
        timeRange: { field: "day", type: "timestamp", range },
      },
    },
  ],
  dateFilters: [
    {
      id: "period",
      label: "Period",
      defaultRange: range,
      comparison: { baseline: "previous_period" },
      targets: [{ chartId: "chart", field: "day", type: "timestamp" }],
    },
  ],
};
test("comparison controls validate bindings and change only declared reporting windows", () => {
  const saved = dashboardInputSchema.parse(dashboard);
  const value = defaultDateFilterValue(saved.dateFilters![0]);
  assert.deepEqual(value, {
    kind: "comparison",
    range,
    baseline: "previous_period",
  });
  const updated = applyDateFilters(saved, saved.charts[0], {
    period: {
      kind: "comparison",
      range: { kind: "current", unit: "month" },
      baseline: "previous_year",
    },
  });
  assert.equal(updated.comparison!.baseline, "previous_year");
  assert.equal(updated.comparison!.range.range.kind, "current");
  assert.deepEqual(updated.timeRange, saved.charts[0].query.timeRange);
  assert.deepEqual(saved.charts[0].query.comparison!.range.range, range);
  for (const values of [
    { period: null },
    { period: range },
    { unknown: null },
  ] as DateFilterValues[])
    assert.throws(() => applyDateFilters(saved, saved.charts[0], values));
  const f = saved.dateFilters![0];
  for (const controls of [
    [{ ...f, defaultRange: undefined }],
    [f, { ...f, id: "second" }],
    [
      {
        ...f,
        targets: [{ chartId: "chart", field: "other", type: "timestamp" }],
      },
    ],
    [{ ...f, targets: [{ chartId: "chart", field: "day", type: "date" }] }],
  ])
    assert.equal(
      dashboardInputSchema.safeParse({ ...saved, dateFilters: controls })
        .success,
      false,
    );
  assert.equal(
    dashboardInputSchema.safeParse({
      ...saved,
      dateFilters: [
        { ...f, targets: [{ ...f.targets[0], timezone: "America/New_York" }] },
      ],
    }).success,
    false,
  );
  const ordinary = { ...saved, dateFilters: [{ ...f, comparison: undefined }] };
  assert.throws(() =>
    applyDateFilters(ordinary, saved.charts[0], { period: value }),
  );
});
