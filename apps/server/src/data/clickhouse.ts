import { recordStatement } from "./author-diagnostics.js";
import { databaseDeadline } from "./execution-context.js";
import type { BoundStatement } from "./sql-authoring.js";
import { createClient, ClickHouseLogLevel } from "@clickhouse/client";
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

export class ClickHouseExecutor implements DataExecutor {
  readonly sqlDialect = "clickhouse" as const;
  private config(credential: string) {
    try {
      const url = new URL(credential);
      const database = decodeURIComponent(url.pathname.slice(1));
      if (
        !["clickhouse:", "clickhouses:"].includes(url.protocol) ||
        !url.hostname ||
        !database ||
        database.includes("/") ||
        url.search ||
        url.hash
      )
        throw new Error();
      return {
        url: `${url.protocol === "clickhouses:" ? "https" : "http"}://${url.hostname}:${url.port || (url.protocol === "clickhouses:" ? "8443" : "8123")}`,
        username: decodeURIComponent(url.username) || "default",
        password: decodeURIComponent(url.password),
        database,
      };
    } catch {
      return fail(
        400,
        "INVALID_CONNECTION",
        "Use clickhouses://user:password@host:8443/database for TLS or clickhouse://user:password@host:8123/database for explicit plaintext, without URL options",
      );
    }
  }
  validateConnection(credential: string) {
    this.config(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(query, dataset, filters, "clickhouse");
  }
  private async run(
    credential: string,
    query: string,
    query_params: Record<string, unknown> = {},
  ) {
    const client = createClient({
      ...this.config(credential),
      request_timeout: 6000,
      keep_alive: { enabled: false },
      log: { level: ClickHouseLogLevel.OFF },
      clickhouse_settings: {
        readonly: "2",
        join_use_nulls: 1,
        join_default_strictness: "ALL",
        max_execution_time: 5,
        max_memory_usage: "268435456",
        max_threads: 2,
        max_result_rows: "10000",
        max_result_bytes: "16777216",
        result_overflow_mode: "throw",
        prefer_column_name_to_alias: 1,
        output_format_json_quote_64bit_integers: 1,
        output_format_json_quote_decimals: 1,
        session_timezone: "UTC",
      },
    });
    try {
      const result = await client.query({
        query,
        query_params,
        format: "JSON",
        abort_signal: databaseDeadline(6000),
      });
      return await result.json<Record<string, unknown>>();
    } finally {
      await client.close();
    }
  }
  async test(credential: string) {
    await this.run(credential, "SELECT 1");
  }
  async catalog(credential: string): Promise<Catalog> {
    const result = await this.run(
      credential,
      "SELECT database, table, name, type FROM system.columns WHERE database = currentDatabase() ORDER BY table, position",
    );
    const tables: Catalog["tables"] = [];
    for (const row of result.data) {
      const schema = String(row.database),
        name = String(row.table);
      let table = tables.find((t) => t.schema === schema && t.name === name);
      if (!table) {
        table = { schema, name, columns: [] };
        tables.push(table);
      }
      table.columns.push({ name: String(row.name), type: String(row.type) });
    }
    return { tables };
  }
  async execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    filters: Filter[],
  ): Promise<QueryResult> {
    const compiled = compileQuery(query, dataset, filters, "clickhouse");
    return this.executeStatement(credential, compiled);
  }
  async executeStatement(
    credential: string,
    compiled: BoundStatement,
  ): Promise<StatementResult> {
    recordStatement(compiled);
    const result = await this.run(
      credential,
      compiled.text,
      Object.fromEntries(
        compiled.values.map((value, i) => [`p${i + 1}`, value]),
      ),
    );
    if (!result.meta) throw new Error("Missing result column metadata");
    const rows = result.data.slice(0, compiled.limit);
    return {
      columns: result.meta.map((c) => c.name),
      ...(compiled.describe
        ? {
            fields: result.meta.map((c) => ({
              name: c.name,
              databaseType: c.type,
              nullable: /^(Nullable\(|LowCardinality\(Nullable\()/.test(c.type)
                ? true
                : null,
            })),
          }
        : {}),
      rows,
      rowCount: rows.length,
      truncated: result.data.length > compiled.limit,
    };
  }
}
