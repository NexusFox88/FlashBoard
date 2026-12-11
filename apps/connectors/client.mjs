import { executeInput } from "./input.mjs";
import {
  resolveTimeRange,
  resolveQueryComparison,
  resolveComparisonSeries,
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
  let additional, comparisonBounds;
  try {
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
      ...(bounds ? { timeRangeBounds: bounds } : {}),
      ...(additional ? { additionalTimeRangeBounds: additional } : {}),
    },
    options,
  );
}
