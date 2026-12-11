import test from "node:test";
import assert from "node:assert/strict";
import { resolveComparisonWindows, type TimeRange } from "@flash_board/schema";

const base = {
  field: "ordered_at",
  type: "timestamp" as const,
  timezone: "America/New_York",
  weekStart: 7,
};
const now = Date.parse("2026-03-18T12:15:30.123Z");

test("previous complete periods preserve civil calendars instead of subtracting fixed hours", () => {
  for (const [unit, from, to] of [
    ["day", "2026-03-16T04:00:00Z", "2026-03-17T04:00:00Z"],
    ["week", "2026-03-01T05:00:00Z", "2026-03-08T05:00:00Z"],
    ["month", "2026-01-01T05:00:00Z", "2026-02-01T05:00:00Z"],
    ["quarter", "2025-07-01T04:00:00Z", "2025-10-01T04:00:00Z"],
    ["year", "2024-01-01T05:00:00Z", "2025-01-01T05:00:00Z"],
  ] as const) {
    const result = resolveComparisonWindows(
      { ...base, range: { kind: "relative", unit, count: 1 } },
      "previous_period",
      now,
    );
    assert.equal(result.previous.start, from);
    assert.equal(result.previous.end, to);
    assert.equal(result.alignment, "calendar_progress");
    assert.equal(result.previous.end, result.current.start);
  }
  const multiple = resolveComparisonWindows(
    { ...base, range: { kind: "relative", unit: "month", count: 2 } },
    "previous_period",
    now,
  );
  assert.equal(multiple.previous.startDate, "2025-11-01");
  assert.equal(multiple.previous.endDate, "2026-01-01");
  const custom = resolveComparisonWindows(
    {
      ...base,
      range: { kind: "absolute", start: "2026-03-08", end: "2026-03-15" },
    },
    "previous_period",
    now,
  );
  assert.equal(custom.previous.start, "2026-03-01T05:00:00Z");
  assert.equal(custom.previous.end, "2026-03-08T05:00:00Z");
  assert.equal(
    Date.parse(custom.current.end) - Date.parse(custom.current.start),
    167 * 3600000,
  );
  assert.equal(
    Date.parse(custom.previous.end) - Date.parse(custom.previous.start),
    168 * 3600000,
  );
  assert.equal(custom.alignment, "calendar_days");
});

test("current periods compare matching calendar progress and cap short prior periods", () => {
  for (const [unit, from, to] of [
    ["day", "2026-03-17T04:00:00Z", "2026-03-17T12:15:30.123Z"],
    ["week", "2026-03-08T05:00:00Z", "2026-03-11T12:15:30.123Z"],
    ["month", "2026-02-01T05:00:00Z", "2026-02-18T13:15:30.123Z"],
    ["quarter", "2025-10-01T04:00:00Z", "2025-12-16T13:15:30.123Z"],
    ["year", "2025-01-01T05:00:00Z", "2025-03-18T12:15:30.123Z"],
  ] as const) {
    const result = resolveComparisonWindows(
      { ...base, range: { kind: "current", unit } },
      "previous_period",
      now,
    );
    assert.equal(result.previous.start, from);
    assert.equal(result.previous.end, to);
    assert.equal(result.current.end, "2026-03-18T12:15:30.123Z");
    assert.equal(result.clamped, false);
  }
  const shortMonth = resolveComparisonWindows(
    { ...base, range: { kind: "current", unit: "month" } },
    "previous_period",
    Date.parse("2026-03-31T16:00:00Z"),
  );
  assert.equal(shortMonth.previous.end, "2026-03-01T05:00:00Z");
  assert.equal(shortMonth.clamped, true);
  const dateMonth = resolveComparisonWindows(
    { ...base, type: "date", range: { kind: "current", unit: "month" } },
    "previous_period",
    Date.parse("2026-03-31T16:00:00Z"),
  );
  assert.equal(dateMonth.previous.start, "2026-02-01");
  assert.equal(dateMonth.previous.end, "2026-03-01");
  assert.equal(dateMonth.clamped, true);
  const empty = resolveComparisonWindows(
    { ...base, range: { kind: "current", unit: "day" } },
    "previous_period",
    Date.parse("2026-03-08T05:00:00Z"),
  );
  assert.equal(empty.previous.start, empty.previous.end);
});

test("rolling and exact windows compare equal elapsed time while year comparison uses local anniversaries", () => {
  const rolling = resolveComparisonWindows(
    { ...base, range: { kind: "rolling", unit: "hour", count: 24 } },
    "previous_period",
    Date.parse("2026-03-09T04:00:00Z"),
  );
  assert.equal(rolling.previous.start, "2026-03-07T04:00:00Z");
  assert.equal(rolling.previous.end, "2026-03-08T04:00:00Z");
  assert.equal(rolling.alignment, "elapsed_time");
  const exact = resolveComparisonWindows(
    {
      ...base,
      range: {
        kind: "instant",
        start: "2026-11-01T05:30:00.123Z",
        end: "2026-11-01T06:30:00.124Z",
      },
    },
    "previous_period",
    now,
  );
  assert.equal(exact.previous.start, "2026-11-01T04:30:00.122Z");
  assert.equal(exact.previous.end, "2026-11-01T05:30:00.123Z");
  const year = resolveComparisonWindows(
    { ...base, range: { kind: "current", unit: "month" } },
    "previous_year",
    Date.parse("2024-02-29T17:30:00.123Z"),
  );
  assert.equal(year.previous.start, "2023-02-01T05:00:00Z");
  assert.equal(year.previous.end, "2023-02-28T17:30:00.123Z");
  assert.equal(year.clamped, true);
  assert.equal(year.alignment, "calendar_anniversary");
  const date = resolveComparisonWindows(
    {
      ...base,
      type: "date",
      range: { kind: "absolute", start: "2024-02-29", end: "2024-03-01" },
    },
    "previous_year",
    now,
  );
  assert.equal(date.previous.start, "2023-02-28");
  assert.equal(date.previous.end, "2023-03-01");
});

test("comparison keeps bindings immutable and rejects unsupported calendars instead of fabricating a baseline", () => {
  const input: TimeRange = Object.freeze({
    ...base,
    range: Object.freeze({
      kind: "absolute" as const,
      start: "2026-01-01",
      end: "2026-01-02",
    }),
  });
  const before = JSON.stringify(input);
  const result = resolveComparisonWindows(input, "previous_year", now);
  assert.equal(JSON.stringify(input), before);
  for (const window of [result.current, result.previous]) {
    assert.equal(window.field, input.field);
    assert.equal(window.timezone, input.timezone);
    assert.equal(window.type, input.type);
    assert.equal(window.weekStart, input.weekStart);
  }
  assert.throws(() =>
    resolveComparisonWindows(
      {
        ...base,
        range: { kind: "absolute", start: "0100-01-01", end: "0100-01-02" },
      },
      "previous_year",
      now,
    ),
  );
  assert.throws(() =>
    resolveComparisonWindows(
      {
        ...base,
        type: "date",
        range: { kind: "absolute", start: "2024-02-28", end: "2024-02-29" },
      },
      "previous_year",
      now,
    ),
  );
  assert.throws(() =>
    resolveComparisonWindows(
      {
        ...base,
        range: { kind: "absolute", start: "2024-02-28", end: "2024-02-29" },
      },
      "previous_year",
      now,
    ),
  );
  assert.throws(() =>
    resolveComparisonWindows(
      {
        ...base,
        range: {
          kind: "instant",
          start: "2026-11-01T05:30:00Z",
          end: "2026-11-01T06:30:00Z",
        },
      },
      "previous_year",
      now,
    ),
  );
  assert.throws(() =>
    resolveComparisonWindows(
      {
        ...base,
        timezone: "Pacific/Apia",
        range: { kind: "absolute", start: "2011-12-31", end: "2012-01-01" },
      },
      "previous_period",
      now,
    ),
  );
});

test("partial calendar progress uses Temporal gap and overlap rules rather than guessing offsets", () => {
  const gap = resolveComparisonWindows(
    { ...base, range: { kind: "current", unit: "day" } },
    "previous_period",
    Date.parse("2026-03-09T06:30:00Z"),
  );
  assert.equal(gap.previous.start, "2026-03-08T05:00:00Z");
  assert.equal(
    gap.previous.end,
    "2026-03-08T07:30:00Z",
    "missing 02:30 moves forward by the DST gap",
  );
  const fold = resolveComparisonWindows(
    { ...base, range: { kind: "current", unit: "day" } },
    "previous_period",
    Date.parse("2026-11-02T06:30:00Z"),
  );
  assert.equal(fold.previous.start, "2026-11-01T04:00:00Z");
  assert.equal(
    fold.previous.end,
    "2026-11-01T05:30:00Z",
    "ambiguous 01:30 selects the earlier instant",
  );
  const fractional = resolveComparisonWindows(
    {
      ...base,
      timezone: "Asia/Kathmandu",
      range: { kind: "current", unit: "month" },
    },
    "previous_period",
    Date.parse("2026-01-01T20:00:00Z"),
  );
  assert.equal(fractional.previous.start, "2025-11-30T18:15:00Z");
  assert.equal(fractional.previous.end, "2025-12-01T20:00:00Z");
});
