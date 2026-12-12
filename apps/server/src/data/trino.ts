import { recordStatement } from "./author-diagnostics.js";
import { databaseDeadline } from "./execution-context.js";
import type { BoundStatement } from "./sql-authoring.js";
import { DataSourceFailure, classifyFailure } from "./failure.js";
import { parse } from "lossless-json";
import { setTimeout as delay } from "node:timers/promises";
import type {
  Catalog,
  Dataset,
  Filter,
  Query,
  QueryResult,
} from "@flash_board/schema";
import type { DataExecutor, StatementResult } from "./executor.js";
import { compileQuery } from "./structured-query.js";
import { fail } from "../errors.js";

interface Page {
  nextUri?: string;
  columns?: { name: string; type: string }[];
  data?: unknown[][];
  error?: unknown;
}
function config(credential: string) {
  try {
    const url = new URL(credential);
    const catalog = decodeURIComponent(url.pathname.slice(1));
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if (
      !["trino:", "trinos:"].includes(url.protocol) ||
      !url.hostname ||
      !user ||
      !catalog ||
      catalog.includes("/") ||
      url.search ||
      url.hash ||
      /[\r\n]/.test(user + catalog) ||
      (password && url.protocol !== "trinos:")
    )
      throw new Error();
    const origin = new URL(
      `${url.protocol === "trinos:" ? "https" : "http"}://${url.hostname}:${url.port || (url.protocol === "trinos:" ? "8443" : "8080")}`,
    ).origin;
    return {
      origin,
      headers: {
        "X-Trino-User": user,
        "X-Trino-Catalog": catalog,
        "X-Trino-Source": "flashboard",
        "X-Trino-Time-Zone": "UTC",
        "X-Trino-Session":
          "query_max_run_time=10s,query_max_execution_time=10s",
        ...(password
          ? {
              Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`,
            }
          : {}),
      },
    };
  } catch {
    return fail(
      400,
      "INVALID_CONNECTION",
      "Use trino://user@host:8080/catalog or trinos://user:password@host:8443/catalog; passwords require TLS and URL options are not accepted",
    );
  }
}

/** Trusted transport options for fault tests; never accepted from an HTTP request. */
interface TransportOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}
/** Coordinator protocol only. Never follows redirects or object-storage spooling URLs. */
export async function runTrinoStatement(
  credential: string,
  statement: string,
  options: TransportOptions = {},
) {
  const { origin, headers } = config(credential);
  const request = options.fetch ?? fetch;
  const signal = databaseDeadline(options.timeoutMs ?? 15000);
  let next: string | undefined;
  let columns: Page["columns"];
  const rows: unknown[][] = [];
  let bytes = 0;
  const trusted = (value: string) => {
    const url = new URL(value);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.hash ||
      !url.pathname.startsWith("/v1/statement/")
    )
      throw new Error("Invalid coordinator continuation");
    return url.href;
  };
  try {
    let url = origin + "/v1/statement";
    for (let pages = 0; pages < 1000; pages++) {
      let response: Response;
      for (;;) {
        response = await request(url, {
          method: pages === 0 ? "POST" : "GET",
          ...(pages === 0 ? { body: statement } : {}),
          headers,
          signal,
          redirect: "error",
        });
        if (![429, 502, 503, 504].includes(response.status)) break;
        await response.body?.cancel();
        const retry = response.headers.get("Retry-After");
        const wait = retry
          ? /^\d+$/.test(retry)
            ? Number(retry) * 1000
            : Date.parse(retry) - Date.now()
          : 100;
        await delay(
          Math.min(15000, Math.max(100, Number.isFinite(wait) ? wait : 100)),
          undefined,
          { signal },
        );
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new DataSourceFailure(
          response.status === 401
            ? "authentication"
            : response.status === 403
              ? "permission"
              : "unknown",
        );
      }
      const chunks: Uint8Array[] = [];
      const reader = response.body.getReader();
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.length;
          if (bytes > (options.maxBytes ?? 16 * 1024 * 1024))
            throw new DataSourceFailure("resource_limit");
          chunks.push(chunk.value);
        }
      } finally {
        await reader.cancel();
      }
      const page = parse(
        Buffer.concat(chunks).toString("utf8"),
        undefined,
        (source) => {
          const value = Number(source);
          return /^-?\d+$/.test(source) && Number.isSafeInteger(value)
            ? value
            : source;
        },
      ) as Page;
      if (!page || typeof page !== "object") throw new Error("Invalid result");
      // Keep the prior continuation available for cancellation if the new one is unsafe.
      const continuation =
        page.nextUri === undefined ? undefined : trusted(page.nextUri);
      if (continuation) next = continuation;
      if (page.error) {
        const name =
          typeof page.error === "object" && "errorName" in page.error
            ? page.error.errorName
            : undefined;
        throw classifyFailure("trino", { code: name });
      }
      if (page.columns) {
        if (
          !Array.isArray(page.columns) ||
          page.columns.some(
            (c) =>
              !c || typeof c.name !== "string" || typeof c.type !== "string",
          ) ||
          new Set(page.columns.map((c) => c.name)).size !== page.columns.length
        )
          throw new Error("Invalid columns");
        if (columns && JSON.stringify(columns) !== JSON.stringify(page.columns))
          throw new Error("Changed columns");
        columns = page.columns;
      }
      if (page.data) {
        if (
          !columns ||
          !Array.isArray(page.data) ||
          page.data.some(
            (row) => !Array.isArray(row) || row.length !== columns!.length,
          )
        )
          throw new Error("Invalid rows");
        rows.push(...page.data);
        if (rows.length > 10000) throw new DataSourceFailure("resource_limit");
      }
      if (!continuation) {
        next = undefined;
        return { columns: columns ?? [], rows };
      }
      url = continuation;
    }
    throw new DataSourceFailure("resource_limit");
  } catch (error) {
    if (signal.aborted) throw new DataSourceFailure("timeout");
    throw classifyFailure("", error);
  } finally {
    if (next) {
      try {
        const response = await request(next, {
          method: "DELETE",
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
      } catch {
        /* Server-side query_max_run_time remains the fallback. */
      }
    }
  }
}
function literal(value: unknown): string {
  if (typeof value === "string") return "'" + value.replaceAll("'", "''") + "'";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value === null) return "NULL";
  throw new Error("Unsupported parameter");
}
export class TrinoExecutor implements DataExecutor {
  readonly sqlDialect = "trino" as const;
  validateConnection(credential: string) {
    config(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(query, dataset, filters, "trino");
  }
  async test(credential: string) {
    await runTrinoStatement(credential, "SELECT 1");
  }
  async catalog(credential: string): Promise<Catalog> {
    const result = await runTrinoStatement(
      credential,
      "SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema <> 'information_schema' ORDER BY table_schema, table_name, ordinal_position LIMIT 10001",
    );
    const tables: Catalog["tables"] = [];
    for (const [schema, name, column, type] of result.rows) {
      if (![schema, name, column, type].every((v) => typeof v === "string"))
        throw new Error("Invalid catalog");
      let table = tables.find((t) => t.schema === schema && t.name === name);
      if (!table) {
        table = { schema: schema as string, name: name as string, columns: [] };
        tables.push(table);
      }
      table.columns.push({ name: column as string, type: type as string });
    }
    return { tables };
  }
  async execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    filters: Filter[],
  ): Promise<QueryResult> {
    const compiled = compileQuery(query, dataset, filters, "trino");
    return this.executeStatement(credential, compiled);
  }
  async executeStatement(
    credential: string,
    compiled: BoundStatement,
  ): Promise<StatementResult> {
    recordStatement(compiled);
    const statement = compiled.values.length
      ? `EXECUTE IMMEDIATE ${literal(compiled.text)} USING ${compiled.values.map(literal).join(", ")}`
      : compiled.text;
    const result = await runTrinoStatement(credential, statement);
    const columns = result.columns.map((c) => c.name);
    const rows = result.rows
      .slice(0, compiled.limit)
      .map((row) =>
        Object.fromEntries(columns.map((name, i) => [name, row[i]])),
      );
    return {
      columns,
      ...(compiled.describe
        ? {
            fields: result.columns.map((c) => ({
              name: c.name,
              databaseType: c.type,
              nullable: null,
            })),
          }
        : {}),
      rows,
      rowCount: rows.length,
      truncated: result.rows.length > compiled.limit,
    };
  }
}
