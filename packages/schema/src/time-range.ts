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
  rangeKind: TimeRange["range"]["kind"];
};

export function periodStart(
  today: Temporal.PlainDate,
  unit: string,
  weekStart: number,
) {
  return unit === "week"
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
}

/** Calendar periods use civil dates; rolling hours use elapsed instant time. */
export function resolveTimeRange(
  input: TimeRange,
  now = Date.now(),
): ResolvedTimeRange {
  const timezone = input.timezone ?? "UTC",
    weekStart = input.weekStart ?? 1;
  const range = input.range;
  const exact =
    range.kind === "instant" ||
    range.kind === "rolling" ||
    (range.kind === "current" && input.type === "timestamp");
  let start: Temporal.PlainDate, end: Temporal.PlainDate;
  let from: string, to: string;
  if (exact) {
    if (input.type !== "timestamp")
      throw new RangeError("Instant ranges require a timestamp field");
    const endInstant =
      range.kind === "instant"
        ? Temporal.Instant.from(range.end)
        : Temporal.Instant.fromEpochMilliseconds(now);
    const startInstant =
      range.kind === "instant"
        ? Temporal.Instant.from(range.start)
        : range.kind === "rolling"
          ? endInstant.subtract({ hours: range.count })
          : periodStart(
              endInstant.toZonedDateTimeISO(timezone).toPlainDate(),
              range.kind === "current" ? range.unit : "day",
              weekStart,
            )
              .toZonedDateTime(timezone)
              .toInstant();
    if (Temporal.Instant.compare(startInstant, endInstant) > 0)
      throw new RangeError("Instant interval is reversed");
    start = startInstant.toZonedDateTimeISO(timezone).toPlainDate();
    end = endInstant.toZonedDateTimeISO(timezone).toPlainDate();
    from = startInstant.toString();
    to = endInstant.toString();
  } else {
    if (range.kind === "absolute") {
      start = Temporal.PlainDate.from(range.start);
      end = Temporal.PlainDate.from(range.end);
    } else if (range.kind === "relative" || range.kind === "current") {
      const today = Temporal.Instant.fromEpochMilliseconds(now)
        .toZonedDateTimeISO(timezone)
        .toPlainDate();
      const boundary = periodStart(today, range.unit, weekStart);
      if (range.kind === "current") {
        start = boundary;
        end = today.add({ days: 1 });
      } else {
        end = boundary;
        start = end.subtract(
          range.unit === "quarter"
            ? { months: range.count * 3 }
            : { [range.unit + "s"]: range.count },
        );
      }
    } else throw new RangeError("Rolling ranges require a timestamp field");
    if (Temporal.PlainDate.compare(start, end) >= 0)
      throw new RangeError("Date interval is empty or reversed");
    from =
      input.type === "date"
        ? start.toString()
        : start.toZonedDateTime(timezone).toInstant().toString();
    to =
      input.type === "date"
        ? end.toString()
        : end.toZonedDateTime(timezone).toInstant().toString();
    if (
      input.type === "timestamp" &&
      Temporal.Instant.compare(
        Temporal.Instant.from(from),
        Temporal.Instant.from(to),
      ) >= 0
    )
      throw new RangeError(
        "The interval contains no instants in this timezone",
      );
  }
  if (
    start.year < 100 ||
    end.year > 9999 ||
    !/^\d{4}-/.test(from) ||
    !/^\d{4}-/.test(to) ||
    from < "0100-01-01"
  )
    throw new RangeError("Date interval is outside the supported calendar");
  return {
    field: input.field,
    type: input.type,
    start: from,
    end: to,
    startDate: start.toString(),
    endDate: end.toString(),
    timezone,
    weekStart,
    rangeKind: range.kind,
  };
}

/** Freeze service-clock boundaries before any adapter or SQL compilation runs. */
export function freezeTimeRange(
  input: TimeRange,
  resolved: ResolvedTimeRange,
): TimeRange {
  return {
    ...input,
    range:
      input.type === "date"
        ? { kind: "absolute", start: resolved.start, end: resolved.end }
        : { kind: "instant", start: resolved.start, end: resolved.end },
  };
}
