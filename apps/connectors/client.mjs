import { executeInput } from "./input.mjs";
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
  return requestConnector(
    python,
    { version: 1, operation: "execute", credential, ...parsed.data },
    options,
  );
}
