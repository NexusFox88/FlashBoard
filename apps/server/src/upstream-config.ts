import { isAbsolute } from "node:path";
export interface UpstreamConfig {
  python: string;
  schemas: (string | null)[];
  timeoutMs: number;
}
export function parseUpstreamConfig(
  value: unknown,
): UpstreamConfig | undefined {
  if (value === undefined) return undefined;
  try {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    const record = value as Record<string, unknown>;
    if (
      Object.keys(record).some(
        (key) => !["python", "schemas", "timeoutMs"].includes(key),
      )
    )
      throw new Error();
    const { python, schemas = [null], timeoutMs = 30000 } = record;
    if (
      typeof python !== "string" ||
      !isAbsolute(python) ||
      python.includes("\0")
    )
      throw new Error();
    if (
      !Array.isArray(schemas) ||
      !schemas.length ||
      schemas.length > 100 ||
      schemas.some(
        (schema) =>
          schema !== null &&
          (typeof schema !== "string" ||
            schema.length > 512 ||
            schema.includes("\0")),
      )
    )
      throw new Error();
    if (
      typeof timeoutMs !== "number" ||
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > 120000
    )
      throw new Error();
    return { python, schemas: [...schemas], timeoutMs };
  } catch {
    throw new Error(
      "Invalid upstream configuration: require an absolute Python path, 1–100 schemas and a 1–120000 ms timeout",
    );
  }
}
export function upstreamFromEnvironment(
  env: NodeJS.ProcessEnv,
): UpstreamConfig | undefined {
  const mode = env.DATA_EXECUTOR ?? "native";
  if (!["native", "upstream"].includes(mode))
    throw new Error("DATA_EXECUTOR must be native or upstream");
  if (mode === "native") {
    if (
      [env.UPSTREAM_PYTHON, env.UPSTREAM_SCHEMAS, env.UPSTREAM_TIMEOUT_MS].some(
        (value) => value !== undefined && value !== "",
      )
    )
      throw new Error("Set DATA_EXECUTOR=upstream to use UPSTREAM_* settings");
    return undefined;
  }
  let schemas: unknown;
  try {
    schemas = JSON.parse(env.UPSTREAM_SCHEMAS ?? "[null]");
  } catch {
    throw new Error(
      "UPSTREAM_SCHEMAS must be a JSON array of schema names or null",
    );
  }
  if (
    env.UPSTREAM_TIMEOUT_MS !== undefined &&
    !/^\d+$/.test(env.UPSTREAM_TIMEOUT_MS)
  )
    throw new Error(
      "UPSTREAM_TIMEOUT_MS must be an integer between 1 and 120000",
    );
  return parseUpstreamConfig({
    python: env.UPSTREAM_PYTHON,
    schemas,
    timeoutMs: Number(env.UPSTREAM_TIMEOUT_MS ?? 30000),
  });
}
