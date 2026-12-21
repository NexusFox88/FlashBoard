import { randomUUID } from "node:crypto";
import { recordStatement } from "./author-diagnostics.js";
import { onDatabaseAbort, databaseSignal } from "./execution-context.js";
import type { BoundStatement } from "./sql-authoring.js";
import pg from "pg";
import { ResultBudget } from "./result-budget.js";
import { DataSourceFailure } from "./failure.js";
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

// Disconnecting a pg socket alone can leave a blocked statement running.
// Match the transaction-local marker as well as the PID so a late cancel
// cannot target a reused backend. No additional role grants are required.
async function cancelStatement(
  credential: string,
  pid: number,
  marker: string,
) {
  const control = new pg.Client({
    connectionString: credential,
    application_name: "flashboard-cancel",
    connectionTimeoutMillis: 500,
    statement_timeout: 500,
    query_timeout: 500,
  });
  control.on("error", () => {});
  try {
    await control.connect();
    await control.query(
      `SELECT pg_catalog.pg_cancel_backend(pid)
         FROM pg_catalog.pg_stat_activity
        WHERE pid = $1 AND application_name = $2 AND state = 'active'
          AND datname = current_database() AND usename = current_user`,
      [pid, marker],
    );
  } catch {
    // A restricted role or a saturated database can deny the extra connection.
    // Socket shutdown and the original statement timeout still apply.
  } finally {
    await control.end().catch(() => {});
  }
}

export class PostgresExecutor implements DataExecutor {
  readonly sqlDialect = "postgres" as const;
  validateConnection(credential: string) {
    let url: URL;
    try {
      url = new URL(credential);
    } catch {
      return fail(400, "INVALID_CONNECTION", "Use a PostgreSQL connection URL");
    }
    if (!["postgres:", "postgresql:"].includes(url.protocol))
      fail(400, "INVALID_CONNECTION", "Use a PostgreSQL connection URL");
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(query, dataset, filters);
  }
  private async transaction<T>(
    credential: string,
    run: (client: pg.Client) => Promise<T>,
  ): Promise<T> {
    const client = new pg.Client({
      connectionString: credential,
      connectionTimeoutMillis: 3000,
      statement_timeout: 5000,
      application_name: "flashboard",
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    client.on("error", () => {});
    // pg.end() during authentication closes the socket but can leave connect()
    // unresolved. Race that promise with cancellation and await one shared close.
    let closing: Promise<void> | undefined;
    const close = () => (closing ??= client.end().catch(() => {}));
    let rejectAbort!: (error: DataSourceFailure) => void;
    const aborted = new Promise<never>((_, reject) => {
      rejectAbort = reject;
    });
    void aborted.catch(() => {});
    const marker = "flashboard-" + randomUUID();
    let pid: number | undefined;
    let cancellation: Promise<void> | undefined;
    const detachAbort = onDatabaseAbort(() => {
      if (pid !== undefined)
        cancellation = cancelStatement(credential, pid, marker);
      void close();
      rejectAbort(new DataSourceFailure("cancelled"));
    });
    try {
      databaseSignal()?.throwIfAborted();
      await Promise.race([client.connect(), aborted]);
      databaseSignal()?.throwIfAborted();
      const work = async () => {
        await client.query("BEGIN READ ONLY");
        const setup = await client.query<{ pid: number }>(
          `SELECT pg_catalog.pg_backend_pid() AS pid,
                  pg_catalog.set_config('application_name', $1, true),
                  pg_catalog.set_config('TimeZone', 'UTC', true),
                  pg_catalog.set_config('statement_timeout', '5s', true)`,
          [marker],
        );
        databaseSignal()?.throwIfAborted();
        pid = setup.rows[0]!.pid;
        const result = await run(client);
        await client.query("COMMIT");
        return result;
      };
      return await Promise.race([
        aborted,
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new DataSourceFailure("timeout"));
            void close();
          }, 6000);
        }),
      ]);
    } finally {
      detachAbort();
      clearTimeout(timer);
      await Promise.all([close(), cancellation]);
    }
  }
  private collect(client: pg.Client, text: string, values: unknown[] = []) {
    return new Promise<{
      rows: Record<string, unknown>[];
      columns: string[];
      nativeFields: pg.FieldDef[];
    }>((resolve, reject) => {
      const budget = new ResultBudget();
      const rows: Record<string, unknown>[] = [];
      let stopped = false;
      const abort = (error: unknown) => {
        if (stopped) return;
        stopped = true;
        reject(error);
        void client.end().catch(() => {});
      };
      // Use row events without callback/query_timeout, which enable driver accumulation.
      const statement = new pg.Query({ text, values });
      statement.on("error", abort);
      statement.on("row", (row) => {
        if (stopped) return;
        try {
          budget.row(row);
          rows.push(row);
        } catch (error) {
          abort(error);
        }
      });
      statement.on("end", (result) => {
        if (stopped) return;
        try {
          const columns = result.fields.map((f) => f.name);
          budget.account(columns);
          stopped = true;
          resolve({ rows, columns, nativeFields: result.fields });
        } catch (error) {
          abort(error);
        }
      });
      client.query(statement);
    });
  }
  async test(credential: string) {
    await this.transaction(credential, async (client) => {
      await client.query("SELECT 1");
    });
  }
  async catalog(credential: string): Promise<Catalog> {
    return this.transaction(credential, async (client) => {
      const result = await this.collect(
        client,
        `SELECT c.table_schema AS schema,c.table_name AS name,c.column_name AS column,c.data_type AS type FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name WHERE c.table_schema NOT IN ('pg_catalog','information_schema') AND c.table_schema NOT LIKE 'pg_%' AND t.table_type IN ('BASE TABLE','VIEW') ORDER BY c.table_schema,c.table_name,c.ordinal_position`,
      );
      const tables: Catalog["tables"] = [];
      for (const entry of result.rows) {
        const row = entry as {
          schema: string;
          name: string;
          column: string;
          type: string;
        };
        let table = tables.find(
          (t) => t.schema === row.schema && t.name === row.name,
        );
        if (!table) {
          table = { schema: row.schema, name: row.name, columns: [] };
          tables.push(table);
        }
        table.columns.push({ name: row.column, type: row.type });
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
    const compiled = compileQuery(query, dataset, filters);
    return this.executeStatement(credential, compiled);
  }
  async executeStatement(
    credential: string,
    compiled: BoundStatement,
  ): Promise<StatementResult> {
    recordStatement(compiled);
    return this.transaction(credential, async (client) => {
      const result = await this.collect(client, compiled.text, compiled.values);
      const rows = result.rows.slice(0, compiled.limit);
      const types = compiled.describe
        ? await client.query<{ type: string }>(
            "SELECT pg_catalog.format_type(t.oid, t.modifier) AS type FROM unnest($1::oid[], $2::integer[]) WITH ORDINALITY AS t(oid, modifier, position) ORDER BY t.position",
            [
              result.nativeFields.map((f) => f.dataTypeID),
              result.nativeFields.map((f) => f.dataTypeModifier),
            ],
          )
        : undefined;
      return {
        columns: result.columns,
        ...(types
          ? {
              fields: result.columns.map((name, i) => ({
                name,
                databaseType: types.rows[i].type,
                nullable: null,
              })),
            }
          : {}),
        rows,
        rowCount: rows.length,
        truncated: result.rows.length > compiled.limit,
      };
    });
  }
}
