import {
  metricFormatSchema,
  reportingTimezoneSchema,
  type MetricFormat,
  type QueryResult,
} from "@flash_board/schema";

export const valueText = (value: unknown) =>
  value == null
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
export const numberText = (value: number) =>
  new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
    notation: Math.abs(value) >= 1e6 ? "compact" : "standard",
  }).format(value);

const timeFormatters = new Map<string, Intl.DateTimeFormat>();
export function resultText(
  data: Pick<QueryResult, "formats" | "timezones">,
  field: string,
  value: unknown,
  part?: "date" | "time",
): string {
  const zone =
    data.timezones && Object.hasOwn(data.timezones, field)
      ? data.timezones[field]
      : undefined;
  if (
    zone &&
    typeof value === "string" &&
    /(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    reportingTimezoneSchema.safeParse(zone).success
  ) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) {
      const key = JSON.stringify([zone, part]);
      let formatter = timeFormatters.get(key);
      if (!formatter) {
        formatter = new Intl.DateTimeFormat(undefined, {
          timeZone: zone,
          ...(part === "time"
            ? {}
            : { year: "numeric", month: "short", day: "numeric" }),
          ...(part === "date"
            ? {}
            : {
                hour: "2-digit",
                minute: "2-digit",
                timeZoneName: "shortOffset",
                hourCycle: "h23",
              }),
        });
        if (timeFormatters.size >= 64)
          timeFormatters.delete(timeFormatters.keys().next().value!);
        timeFormatters.set(key, formatter);
      }
      return formatter.format(date);
    }
  }
  return metricText(value, resultFormat(data, field));
}

const formatters = new Map<string, Intl.NumberFormat>();
// Modern Intl accepts decimal strings without first rounding them to binary64.
// Older hosts fall back to exact raw text rather than silently corrupting values.
const exactStringFormatting =
  new Intl.NumberFormat("en-US", { useGrouping: false }).format(
    "9007199254740993" as unknown as number,
  ) === "9007199254740993";

export function resultFormat(
  data: Pick<QueryResult, "formats">,
  field: string,
): MetricFormat | undefined {
  if (!data.formats || !Object.hasOwn(data.formats, field)) return undefined;
  const parsed = metricFormatSchema.safeParse(data.formats[field]);
  return parsed.success ? parsed.data : undefined;
}

export function metricText(
  value: unknown,
  format?: MetricFormat,
  locale?: string,
  axis = false,
): string {
  if (value == null) return valueText(value);
  const parsed = metricFormatSchema.safeParse(format);
  if (!parsed.success) return valueText(value);
  if (typeof value === "string") {
    if (
      !exactStringFormatting ||
      value.length > 1000 ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) ||
      !Number.isFinite(Number(value))
    )
      return valueText(value);
  } else if (
    (typeof value !== "number" || !Number.isFinite(value)) &&
    typeof value !== "bigint"
  )
    return valueText(value);
  const f = parsed.data;
  const options: Intl.NumberFormatOptions = {
    style: f.style === "number" ? "decimal" : f.style,
    ...(f.style === "currency" ? { currency: f.currency } : {}),
    ...(f.precision === undefined
      ? f.style === "currency"
        ? {}
        : { maximumFractionDigits: 2 }
      : {
          minimumFractionDigits: f.precision,
          maximumFractionDigits: f.precision,
        }),
    ...(axis
      ? {
          minimumFractionDigits: 0,
          maximumFractionDigits: 1,
          notation:
            Math.abs(Number(value)) >= 10000 && f.style !== "percent"
              ? "compact"
              : "standard",
        }
      : {}),
  };
  try {
    const key = JSON.stringify([locale, options]);
    let formatter = formatters.get(key);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, options);
      if (formatters.size >= 64)
        formatters.delete(formatters.keys().next().value!);
      formatters.set(key, formatter);
    }
    // TypeScript's older Intl declaration omits the supported decimal-string input.
    return formatter.format(value as number | bigint);
  } catch {
    return valueText(value);
  }
}
