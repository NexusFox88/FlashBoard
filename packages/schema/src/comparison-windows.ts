import { Temporal } from "@js-temporal/polyfill";
import type { ComparisonMode, TimeRange, QueryComparison } from "./index.js";
import { resolveTimeRange, type ResolvedTimeRange } from "./time-range.js";

export type ComparisonWindows = {
  mode: ComparisonMode;
  current: ResolvedTimeRange;
  previous: ResolvedTimeRange;
  alignment:
    | "calendar_progress"
    | "calendar_anniversary"
    | "calendar_days"
    | "elapsed_time";
  clamped: boolean;
};

export type ResolvedQueryComparison = Omit<
  ComparisonWindows,
  "mode" | "alignment"
> & {
  mode: ComparisonMode | "custom";
  alignment: ComparisonWindows["alignment"] | "explicit";
};

export function resolveQueryComparison(
  input: QueryComparison,
  now = Date.now(),
): ResolvedQueryComparison {
  if (typeof input.baseline === "string")
    return resolveComparisonWindows(input.range, input.baseline, now);
  return {
    mode: "custom",
    alignment: "explicit",
    clamped: false,
    current: resolveTimeRange(input.range, now),
    previous: resolveTimeRange({ ...input.range, range: input.baseline }, now),
  };
}

/** Plan both windows with the same clock. This does not read data or relax filters. */
export function resolveComparisonWindows(
  input: TimeRange,
  mode: ComparisonMode,
  now = Date.now(),
): ComparisonWindows {
  if (mode !== "previous_period" && mode !== "previous_year")
    throw new RangeError("Unknown comparison mode");
  const current = resolveTimeRange(input, now);
  const dateOnly = input.type === "date";
  const startDate = Temporal.PlainDate.from(current.startDate);
  const endDate = Temporal.PlainDate.from(current.endDate);
  const startInstant = dateOnly
    ? undefined
    : Temporal.Instant.from(current.start);
  const endInstant = dateOnly ? undefined : Temporal.Instant.from(current.end);
  const zone = current.timezone;
  const range = input.range;
  let previousRange: TimeRange["range"];
  let alignment: ComparisonWindows["alignment"];
  let clamped = false;

  if (mode === "previous_year") {
    alignment = "calendar_anniversary";
    const from = startDate.subtract({ years: 1 });
    const to = endDate.subtract({ years: 1 });
    clamped = from.day !== startDate.day || to.day !== endDate.day;
    previousRange = dateOnly
      ? { kind: "absolute", start: from.toString(), end: to.toString() }
      : {
          kind: "instant",
          start: startInstant!
            .toZonedDateTimeISO(zone)
            .subtract({ years: 1 })
            .toInstant()
            .toString(),
          end: endInstant!
            .toZonedDateTimeISO(zone)
            .subtract({ years: 1 })
            .toInstant()
            .toString(),
        };
  } else if (range.kind === "rolling" || range.kind === "instant") {
    alignment = "elapsed_time";
    const milliseconds =
      endInstant!.epochMilliseconds - startInstant!.epochMilliseconds;
    previousRange = {
      kind: "instant",
      start: startInstant!.subtract({ milliseconds }).toString(),
      end: startInstant!.toString(),
    };
  } else if (range.kind === "relative") {
    alignment = "calendar_progress";
    const amount =
      range.unit === "quarter"
        ? { months: range.count * 3 }
        : { [range.unit + "s"]: range.count };
    previousRange = {
      kind: "absolute",
      start: startDate.subtract(amount).toString(),
      end: startDate.toString(),
    };
  } else if (range.kind === "absolute") {
    alignment = "calendar_days";
    const days = endDate.since(startDate).days;
    previousRange = {
      kind: "absolute",
      start: startDate.subtract({ days }).toString(),
      end: startDate.toString(),
    };
  } else {
    alignment = "calendar_progress";
    const amount =
      range.unit === "quarter" ? { months: 3 } : { [range.unit + "s"]: 1 };
    const priorStart = startDate.subtract(amount);
    const progressDays = endDate.since(startDate).days;
    const candidate = priorStart.add({ days: progressDays });
    if (dateOnly) {
      clamped = Temporal.PlainDate.compare(candidate, startDate) > 0;
      previousRange = {
        kind: "absolute",
        start: priorStart.toString(),
        end: (clamped ? startDate : candidate).toString(),
      };
    } else {
      const priorStartInstant = priorStart.toZonedDateTime(zone).toInstant();
      const candidateEnd = candidate
        .toZonedDateTime({
          timeZone: zone,
          plainTime: endInstant!.toZonedDateTimeISO(zone).toPlainTime(),
        })
        .toInstant();
      clamped = Temporal.Instant.compare(candidateEnd, startInstant!) > 0;
      previousRange = {
        kind: "instant",
        start: priorStartInstant.toString(),
        end: (clamped ? startInstant! : candidateEnd).toString(),
      };
    }
  }
  const previous = resolveTimeRange({ ...input, range: previousRange }, now);
  if (previous.start === previous.end && current.start !== current.end)
    throw new RangeError(
      "Calendar anniversary collapses a nonempty comparison window",
    );
  return { mode, current, previous, alignment, clamped };
}
