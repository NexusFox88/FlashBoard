import { Temporal } from "@js-temporal/polyfill";
import type { Query } from "./index.js";
import {
  resolveQueryComparison,
  type ResolvedQueryComparison,
} from "./comparison-windows.js";
import type { ResolvedTimeRange } from "./time-range.js";
import { resolveTimeRange, periodStart } from "./time-range.js";

export type ComparisonBucket = { key: string; start: string; end: string };
export type ComparisonSeries = {
  current: ComparisonBucket | null;
  previous: ComparisonBucket | null;
}[];
export const MAX_COMPARISON_BUCKETS = 1000;

/** Calendar buckets are paired by position, retaining both original labels.
 * Missing sides remain absent, never stretched or clamped into another bucket. */
export function resolveComparisonSeries(
  query: Query,
  windows: ResolvedQueryComparison,
): ComparisonSeries | undefined {
  if (!query.comparison?.timeAlignment) return undefined;
  const time = query.timeDimensions?.[0];
  if (
    !time ||
    query.timeDimensions!.length !== 1 ||
    time.field !== windows.current.field
  )
    throw new RangeError(
      "Comparison series requires one matching time dimension",
    );
  if (
    (time.timezone !== undefined &&
      time.timezone !== windows.current.timezone) ||
    (time.weekStart !== undefined &&
      time.weekStart !== windows.current.weekStart)
  )
    throw new RangeError("Comparison bucket calendar must match the window");
  const grain = time.grain;
  const buckets = (window: ResolvedTimeRange) => calendarBuckets(window, grain);
  const current = buckets(windows.current),
    previous = buckets(windows.previous);
  return Array.from(
    { length: Math.max(current.length, previous.length) },
    (_, i) => ({ current: current[i] ?? null, previous: previous[i] ?? null }),
  );
}

/** Reuse the comparison calendar for ordinary filled trends. */
export function resolveQuerySeries(
  query: Query,
  now = Date.now(),
): ComparisonSeries | undefined {
  if (query.comparison)
    return resolveComparisonSeries(
      query,
      resolveQueryComparison(query.comparison, now),
    );
  if (!query.timeSeries) return undefined;
  const time = query.timeDimensions?.[0],
    range = query.timeRange;
  if (
    !time ||
    query.timeDimensions!.length !== 1 ||
    !range ||
    time.field !== range.field
  )
    throw new RangeError(
      "Calendar fill requires one matching time dimension and a saved range",
    );
  const window = resolveTimeRange(range, now);
  if (
    (time.timezone !== undefined && time.timezone !== window.timezone) ||
    (time.weekStart !== undefined && time.weekStart !== window.weekStart)
  )
    throw new RangeError("Calendar fill must use the range calendar");
  return calendarBuckets(window, time.grain).map((current) => ({
    current,
    previous: null,
  }));
}

function calendarBuckets(
  window: ResolvedTimeRange,
  grain: NonNullable<Query["timeDimensions"]>[number]["grain"],
): ComparisonBucket[] {
  const dateOnly = window.type === "date";
  if (dateOnly && grain === "hour")
    throw new RangeError("Date fields cannot use hourly comparison buckets");
  const compare = dateOnly
    ? Temporal.PlainDate.compare
    : Temporal.Instant.compare;
  if (compare(window.start, window.end) === 0) return [];
  const zoned = dateOnly
    ? undefined
    : Temporal.Instant.from(window.start).toZonedDateTimeISO(window.timezone);
  let date = periodStart(
    dateOnly ? Temporal.PlainDate.from(window.start) : zoned!.toPlainDate(),
    grain,
    window.weekStart,
  );
  let hour =
    grain === "hour"
      ? zoned!.round({ smallestUnit: "hour", roundingMode: "floor" })
      : undefined;
  const key = () =>
    hour
      ? hour.toInstant().toString()
      : dateOnly
        ? date.toString()
        : date.toZonedDateTime(window.timezone).toInstant().toString();
  let from = key();
  const result: ComparisonBucket[] = [];
  while (compare(from, window.end) < 0) {
    if (result.length >= MAX_COMPARISON_BUCKETS)
      throw new RangeError("Time series has too many calendar buckets");
    if (hour) hour = hour.add({ hours: 1 });
    else
      date = date.add(
        grain === "quarter" ? { months: 3 } : { [grain + "s"]: 1 },
      );
    const next = key();
    if (compare(next, from) <= 0)
      throw new RangeError("Calendar bucket does not advance");
    result.push({
      key: from,
      start: compare(from, window.start) < 0 ? window.start : from,
      end: compare(next, window.end) > 0 ? window.end : next,
    });
    from = next;
  }
  return result;
}
