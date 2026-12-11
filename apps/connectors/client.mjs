import { executeInput } from "./input.mjs";
import { resolveTimeRange } from "@flash_board/schema";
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
  let bounds;
  if (parsed.data.query.timeRange) {
    try {
      const range = resolveTimeRange(parsed.data.query.timeRange);
      bounds = { start: range.start, end: range.end };
    } catch {
      return Promise.reject(new ConnectorTransportError("INVALID_REQUEST"));
    }
  }
  const { timeRangeBounds: _, ...payload } = parsed.data;
  return requestConnector(
    python,
    {
      version: 1,
      operation: "execute",
      credential,
      ...payload,
      ...(bounds ? { timeRangeBounds: bounds } : {}),
    },
    options,
  );
}
