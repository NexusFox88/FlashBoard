import { recordStatement } from "./author-diagnostics.js";
import { onDatabaseAbort, databaseSignal } from "./execution-context.js";
import type { BoundStatement } from "./sql-authoring.js";
import { DataSourceFailure } from "./failure.js";
import type { DuckDBConnection, DuckDBValue } from "@duckdb/node-api";
import type {
  Catalog,
  Dataset,
  Query,
  Filter,
  QueryResult,
} from "@flash_board/schema";
import { fileURLToPath } from "node:url";
import { stat } from "node:fs/promises";
import { compileQuery } from "./structured-query.js";
import type { DataExecutor, StatementResult } from "./executor.js";
import { fail } from "../errors.js";

export class DuckDBExecutor implements DataExecutor {
  readonly sqlDialect = "duckdb" as const;
  private path(credential: string) {
    try {
      const url = new URL(credential);
      if (
        url.protocol !== "duckdb:" ||
        url.host ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !url.pathname.startsWith("/")
      )
        throw new Error();
      return fileURLToPath(new URL("file://" + url.pathname));
    } catch {
      return fail(
        400,
        "INVALID_CONNECTION",
        "Use duckdb:///absolute/path/to/existing.duckdb without URL options",
      );
    }
  }
  validateConnection(credential: string) {
    this.path(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(query, dataset, filters, "duckdb");
  }
  private async run<T>(
    credential: string,
    operation: (connection: DuckDBConnection) => Promise<T>,
  ): Promise<T> {
    const path = this.path(credential);
    if (!(await stat(path)).isFile())
      throw new Error("DuckDB requires an existing database file");
    const { DuckDBInstance } = await import("@duckdb/node-api");
    const instance = await DuckDBInstance.create(path, {
      access_mode: "READ_ONLY",
      enable_external_access: "false",
      autoinstall_known_extensions: "false",
      autoload_known_extensions: "false",
      threads: "2",
      memory_limit: "256MB",
    });
    let connection: DuckDBConnection | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interrupted = false;
    let detachAbort = () => {};
    try {
      connection = await instance.connect();
      detachAbort = onDatabaseAbort(() => connection?.interrupt());
      databaseSignal()?.throwIfAborted();
      timer = setTimeout(() => {
        interrupted = true;
        connection?.interrupt();
      }, 5000);
      await connection.run("SET TimeZone = 'UTC'");
      return await operation(connection);
    } catch (error) {
      if (interrupted) throw new DataSourceFailure("timeout");
      throw error;
    } finally {
      detachAbort();
      clearTimeout(timer);
      connection?.closeSync();
      instance.closeSync();
    }
  }
  async test(credential: string) {
    await this.run(credential, async (c) => {
      await c.run("SELECT 1");
    });
  }
  async catalog(credential: string): Promise<Catalog> {
    return this.run(credential, async (c) => {
      const reader = await c.runAndReadAll(
        "SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_catalog = current_database() AND table_schema NOT IN ('information_schema', 'pg_catalog') ORDER BY table_schema, table_name, ordinal_position",
      );
      const tables: Catalog["tables"] = [];
      for (const row of reader.getRowObjectsJson()) {
        const schema = String(row.table_schema),
          name = String(row.table_name);
        let table = tables.find((t) => t.schema === schema && t.name === name);
        if (!table) {
          table = { schema, name, columns: [] };
          tables.push(table);
        }
        table.columns.push({
          name: String(row.column_name),
          type: String(row.data_type),
        });
      }
      return { tables };
    });
  }
  async execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    filters: Filter[],
  ): Promise<QueryResult> {
    const compiled = compileQuery(query, dataset, filters, "duckdb");
    return this.executeStatement(credential, compiled);
  }
  async executeStatement(
    credential: string,
    compiled: BoundStatement,
  ): Promise<StatementResult> {
    recordStatement(compiled);
    return this.run(credential, async (c) => {
      const reader = await c.runAndReadAll(
        compiled.text,
        compiled.values as DuckDBValue[],
      );
      const all = reader.getRowObjectsJson();
      const rows = all.slice(0, compiled.limit);
      return {
        columns: reader.columnNames(),
        ...(compiled.describe
          ? {
              fields: reader.columnNames().map((name, i) => ({
                name,
                databaseType: reader.columnType(i).toString(),
                nullable: null,
              })),
            }
          : {}),
        rows,
        rowCount: rows.length,
        truncated: all.length > compiled.limit,
      };
    });
  }
}
