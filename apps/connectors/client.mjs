import { executeInput } from "./input.mjs";
import {
  resolveTimeRange,
  resolveQueryComparison,
  resolveComparisonSeries,
  resolveQuerySeries,
} from "@flash_board/schema";
import { requestConnector, ConnectorTransportError } from "./transport.mjs";

/** Trusted backend caller; dataset and policies must come from server state. */
export function executeConnector(python, credential, input, options) {
  const parsed = executeInput.safeParse(input);
  if (
    !parsed.success ||
    typeof credential !== "string" ||
    !credential ||
    credential.length > 8192
  ) {
    return Promise.reject(new ConnectorTransportError("INVALID_REQUEST"));
  }
  const now = Date.now();
  let additional, comparisonBounds, calendarBuckets;
  try {
    if (parsed.data.query.timeSeries && !parsed.data.query.comparison)
      calendarBuckets = resolveQuerySeries(parsed.data.query, now);
    if (parsed.data.query.comparison) {
      const plan = resolveQueryComparison(parsed.data.query.comparison, now);
      comparisonBounds = {
        ...(parsed.data.query.comparison.timeAlignment
          ? { series: resolveComparisonSeries(parsed.data.query, plan) }
          : {}),
        current: { start: plan.current.start, end: plan.current.end },
        previous: { start: plan.previous.start, end: plan.previous.end },
      };
    }
    additional = parsed.data.query.timeRanges?.map((t) => {
      const r = resolveTimeRange(t, now);
      return { start: r.start, end: r.end };
    });
  } catch {
    return Promise.reject(new ConnectorTransportError("INVALID_REQUEST"));
  }
  let bounds;
  if (parsed.data.query.timeRange) {
    try {
      const range = resolveTimeRange(parsed.data.query.timeRange, now);
      bounds = { start: range.start, end: range.end };
    } catch {
      return Promise.reject(new ConnectorTransportError("INVALID_REQUEST"));
    }
  }
  const {
    calendarBuckets: ____,
    comparisonBounds: ___,
    timeRangeBounds: _,
    additionalTimeRangeBounds: __,
    ...payload
  } = parsed.data;
  return requestConnector(
    python,
    {
      version: 1,
      operation: "execute",
      credential,
      ...payload,
      ...(comparisonBounds ? { comparisonBounds } : {}),
      ...(calendarBuckets ? { calendarBuckets } : {}),
      ...(bounds ? { timeRangeBounds: bounds } : {}),
      ...(additional ? { additionalTimeRangeBounds: additional } : {}),
    },
    options,
  );
}
