/** Run the same lifecycle contracts against native or extracted execution. */
export const extractedSql = process.env.TEST_SQL_EXECUTOR === "upstream";
export function sqlTestRuntime() {
  if (!extractedSql) return {};
  if (!process.env.CONNECTOR_PYTHON)
    throw new Error("CONNECTOR_PYTHON required");
  return {
    upstream: {
      python: process.env.CONNECTOR_PYTHON,
      schemas: [null],
      timeoutMs: 30000,
    },
  };
}
export function fileSourceUri(engine: string, path: string) {
  return `${engine}://${extractedSql ? "/" : ""}${path}`;
}
