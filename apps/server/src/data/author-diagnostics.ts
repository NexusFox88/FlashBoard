import { AsyncLocalStorage } from "node:async_hooks";
import type { AuthorDiagnostic } from "@flash_board/schema";

export type AuthorTrace = Pick<AuthorDiagnostic, "statements" | "driver"> & {
  fingerprintOnly?: (text: string, parameterCount: number) => void;
};
export const authorTrace = new AsyncLocalStorage<AuthorTrace>();

/** Chart traces keep only a fingerprint. SQL text is exclusive to author diagnostics. */
export function recordStatement(statement: {
  text: string;
  values: unknown[];
}) {
  const trace = authorTrace.getStore();
  if (!trace || trace.statements.length >= 8) return;
  if (trace.fingerprintOnly)
    return trace.fingerprintOnly(statement.text, statement.values.length);
  trace.statements.push({
    sql: statement.text.slice(0, 65536),
    truncated: statement.text.length > 65536,
    parameters: statement.values
      .map((v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v))
      .slice(0, 5000),
    parameterCount: statement.values.length,
  });
}
