import { Temporal } from "@js-temporal/polyfill";
import { periodStart } from "./time-range.js";
import type { Query, TimeRange } from "./index.js";

type TimeDimension = NonNullable<Query["timeDimensions"]>[number];

/** Match the existing calendar buckets, preserving offsets of repeated hours. */
export function drillTimeRange(
  time: TimeDimension,
  type: "date" | "timestamp",
  value: string,
): TimeRange {
  const timezone = time.timezone ?? "UTC";
  // Driver results may serialize a UTC timestamp with a space and no suffix.
  if (
    !/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d(?::?\d\d)?)?)?$/.test(
      value,
    )
  )
    throw new RangeError("Invalid time bucket");
  const normalized =
    value.length === 10
      ? value + "T00:00:00Z"
      : value
          .replace(" ", "T")
          .replace(/([+-]\d\d)$/, "$1:00")
          .replace(/([+-]\d\d)(\d\d)$/, "$1:$2");
  const start = Temporal.Instant.from(
    /[Z]|[+-]\d\d:\d\d$/.test(normalized) ? normalized : normalized + "Z",
  );
  const zoned = start.toZonedDateTimeISO(timezone);
  if (time.grain === "hour") {
    if (type === "date") throw new RangeError("Date buckets cannot use hours");
    const end = start.add({ hours: 1 });
    let cursor = start;
    const segments: { start: Temporal.Instant; end: Temporal.Instant }[] = [];
    // A non-hour DST transition can make a bucket cover only part of an hour.
    for (let i = 0; Temporal.Instant.compare(cursor, end) < 0 && i < 8; i++) {
      const at = cursor.toZonedDateTimeISO(timezone);
      const transition = at.getTimeZoneTransition("next")?.toInstant();
      const boundary =
        transition && Temporal.Instant.compare(transition, end) < 0
          ? transition
          : end;
      const wall = start.toZonedDateTimeISO(at.offset);
      if (
        !wall.minute &&
        !wall.second &&
        !wall.millisecond &&
        !wall.microsecond &&
        !wall.nanosecond
      )
        segments.push({ start: cursor, end: boundary });
      cursor = boundary;
    }
    if (segments.length !== 1) throw new RangeError("Invalid hour bucket");
    return {
      field: time.field,
      type,
      timezone,
      range: {
        kind: "instant",
        start: segments[0].start.toString(),
        end: segments[0].end.toString(),
      },
    };
  }
  const date = zoned.toPlainDate();
  if (
    !date.equals(periodStart(date, time.grain, time.weekStart ?? 1)) ||
    zoned.minute ||
    zoned.second ||
    zoned.millisecond ||
    zoned.microsecond ||
    zoned.nanosecond
  )
    throw new RangeError("Invalid calendar bucket");
  // Midnight can be skipped or repeated. Keep the selected boundary and use
  // the next civil boundary rather than adding a fixed number of hours.
  const next = date.add(
    time.grain === "quarter" ? { months: 3 } : { [time.grain + "s"]: 1 },
  );
  if (type === "date")
    return {
      field: time.field,
      type,
      timezone,
      range: { kind: "absolute", start: date.toString(), end: next.toString() },
    };
  const earliest = date.toZonedDateTime(timezone).toInstant();
  const latest = date
    .toPlainDateTime()
    .toZonedDateTime(timezone, { disambiguation: "later" })
    .toInstant();
  if (!start.equals(earliest) && !start.equals(latest))
    throw new RangeError("Invalid calendar boundary");
  return {
    field: time.field,
    type,
    timezone,
    range: {
      kind: "instant",
      start: start.toString(),
      end: next.toZonedDateTime(timezone).toInstant().toString(),
    },
  };
}
