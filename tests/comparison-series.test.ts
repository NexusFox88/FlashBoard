import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveComparisonSeries,
  resolveQueryComparison,
  querySchema,
  type Query,
} from "@flash_board/schema";
function plan(
  start: string,
  end: string,
  priorStart: string,
  priorEnd: string,
  grain: "day" | "hour" | "week" | "month" = "day",
  zone = "UTC",
) {
  const query: Query = {
    datasetId: "d",
    metrics: [{ op: "count", as: "n" }],
    timeDimensions: [{ field: "at", grain, as: "period" }],
    comparison: {
      timeAlignment: "position",
      range: {
        field: "at",
        type: "timestamp",
        timezone: zone,
        range: { kind: "instant", start, end },
      },
      baseline: { kind: "instant", start: priorStart, end: priorEnd },
    },
  };
  return resolveComparisonSeries(
    query,
    resolveQueryComparison(query.comparison!),
  )!;
}
test("comparison buckets preserve actual dates, partial edges, absent sides and overlap", () => {
  const result = plan(
    "2026-03-01T12:00:00Z",
    "2026-03-03T06:00:00Z",
    "2026-02-01T00:00:00Z",
    "2026-02-05T00:00:00Z",
  );
  assert.equal(result.length, 4);
  assert.deepEqual(result[0].current, {
    key: "2026-03-01T00:00:00Z",
    start: "2026-03-01T12:00:00Z",
    end: "2026-03-02T00:00:00Z",
  });
  assert.equal(result[2].current!.end, "2026-03-03T06:00:00Z");
  assert.equal(result[3].current, null);
  assert.equal(result[3].previous!.key, "2026-02-04T00:00:00Z");
  assert.equal(
    plan(
      "2026-03-01T00:00:00Z",
      "2026-03-01T00:00:00Z",
      "2026-02-01T00:00:00Z",
      "2026-02-02T00:00:00Z",
    )[0].current,
    null,
  );
  const overlap = plan(
    "2026-03-01T00:00:00Z",
    "2026-03-03T00:00:00Z",
    "2026-03-02T00:00:00Z",
    "2026-03-04T00:00:00Z",
  );
  assert.equal(overlap[0].previous!.key, overlap[1].current!.key);
});
test("comparison hourly and daily buckets preserve DST gaps and repeated hours", () => {
  const spring = plan(
    "2026-03-08T05:00:00Z",
    "2026-03-09T04:00:00Z",
    "2026-03-07T05:00:00Z",
    "2026-03-08T05:00:00Z",
    "hour",
    "America/New_York",
  );
  assert.equal(spring.length, 24);
  assert.equal(spring.filter((x) => x.current).length, 23);
  assert.equal(spring[23].current, null);
  const fall = plan(
    "2026-11-01T04:00:00Z",
    "2026-11-02T05:00:00Z",
    "2026-10-31T04:00:00Z",
    "2026-11-01T04:00:00Z",
    "hour",
    "America/New_York",
  );
  assert.equal(fall.length, 25);
  assert.equal(fall[1].current!.key, "2026-11-01T05:00:00Z");
  assert.equal(fall[2].current!.key, "2026-11-01T06:00:00Z");
  assert.equal(fall[24].previous, null);
  const days = plan(
    "2026-03-07T05:00:00Z",
    "2026-03-10T04:00:00Z",
    "2026-03-01T05:00:00Z",
    "2026-03-04T05:00:00Z",
    "day",
    "America/New_York",
  );
  assert.equal(days.length, 3);
  assert.equal(days[1].current!.end, "2026-03-09T04:00:00Z");
});
test("comparison series bounds work and require explicit positional semantics", () => {
  assert.throws(
    () =>
      plan(
        "2020-01-01T00:00:00Z",
        "2026-01-01T00:00:00Z",
        "2019-01-01T00:00:00Z",
        "2020-01-01T00:00:00Z",
      ),
    /too many/,
  );
  const q = {
    datasetId: "d",
    metrics: [{ op: "count", as: "n" }],
    timeDimensions: [{ field: "at", grain: "day", as: "period" }],
    comparison: {
      range: {
        field: "at",
        type: "date",
        range: { kind: "absolute", start: "2024-02-01", end: "2024-03-01" },
      },
      baseline: "previous_year",
      timeAlignment: "position",
    },
  };
  assert.equal(querySchema.safeParse(q).success, true);
  const parsed = querySchema.parse(q);
  const buckets = resolveComparisonSeries(
    parsed,
    resolveQueryComparison(parsed.comparison!),
  )!;
  assert.equal(buckets.length, 29);
  assert.equal(buckets[28].current!.key, "2024-02-29");
  assert.equal(buckets[28].previous, null);
  assert.equal(
    querySchema.safeParse({
      ...q,
      timeDimensions: [{ field: "other", grain: "day", as: "period" }],
    }).success,
    false,
  );
  assert.equal(
    querySchema.safeParse({
      ...q,
      timeDimensions: [{ field: "at", grain: "hour", as: "period" }],
    }).success,
    false,
  );
});
