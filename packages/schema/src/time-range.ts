import { Temporal } from "@js-temporal/polyfill";
import type { TimeRange } from "./index.js";

export type ResolvedTimeRange = {
  field: string;
  type: "date" | "timestamp";
  start: string;
  end: string;
  startDate: string;
  endDate: string;
  timezone: string;
  weekStart: number;
};

/** Resolve complete calendar periods, never fixed millisecond approximations. */
export function resolveTimeRange(
  input: TimeRange,
  now = Date.now(),
): ResolvedTimeRange {
  const timezone = input.timezone ?? "UTC",
    weekStart = input.weekStart ?? 1;
  let start: Temporal.PlainDate, end: Temporal.PlainDate;
  if (input.range.kind === "absolute") {
    start = Temporal.PlainDate.from(input.range.start);
    end = Temporal.PlainDate.from(input.range.end);
  } else {
    const today = Temporal.Instant.fromEpochMilliseconds(now)
      .toZonedDateTimeISO(timezone)
      .toPlainDate();
    const { unit, count } = input.range;
    end =
      unit === "week"
        ? today.subtract({ days: (today.dayOfWeek - weekStart + 7) % 7 })
        : unit === "month"
          ? today.with({ day: 1 })
          : unit === "quarter"
            ? today.with({
                month: Math.floor((today.month - 1) / 3) * 3 + 1,
                day: 1,
              })
            : unit === "year"
              ? today.with({ month: 1, day: 1 })
              : today;
    start = end.subtract(
      unit === "quarter" ? { months: count * 3 } : { [unit + "s"]: count },
    );
  }
  if (
    start.year < 100 ||
    end.year > 9999 ||
    Temporal.PlainDate.compare(start, end) >= 0
  )
    throw new RangeError("Date interval is outside the supported calendar");
  const startDate = start.toString(),
    endDate = end.toString();
  // With no plain time, Temporal uses the first valid instant of the local day.
  const from =
    input.type === "date"
      ? startDate
      : start.toZonedDateTime(timezone).toInstant().toString();
  const to =
    input.type === "date"
      ? endDate
      : end.toZonedDateTime(timezone).toInstant().toString();
  if (
    input.type === "timestamp" &&
    Temporal.Instant.compare(
      Temporal.Instant.from(from),
      Temporal.Instant.from(to),
    ) >= 0
  )
    throw new RangeError("The interval contains no instants in this timezone");
  return {
    field: input.field,
    type: input.type,
    start: from,
    end: to,
    startDate,
    endDate,
    timezone,
    weekStart,
  };
}
