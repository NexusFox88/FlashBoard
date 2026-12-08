import pg from "pg";
import type {
  Catalog,
  Dataset,
  Filter,
  Query,
  QueryResult,
} from "@flashboard/schema";
import type { DataExecutor } from "./executor.js";
import { compileQuery } from "./postgres-query.js";
import { fail } from "../errors.js";

export class PostgresExecutor implements DataExecutor {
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
      query_timeout: 6000,
      application_name: "flashboard",
    });
    try {
      await client.connect();
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      await client.query("SET LOCAL statement_timeout = '5s'");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } finally {
      await client.end().catch(() => {});
    }
  }
  async test(credential: string) {
    await this.transaction(credential, async (client) => {
      await client.query("SELECT 1");
    });
  }
  async catalog(credential: string): Promise<Catalog> {
    return this.transaction(credential, async (client) => {
      const result = await client.query<{
        schema: string;
        name: string;
        column: string;
        type: string;
      }>(
        `SELECT c.table_schema AS schema,c.table_name AS name,c.column_name AS column,c.data_type AS type FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name WHERE c.table_schema NOT IN ('pg_catalog','information_schema') AND c.table_schema NOT LIKE 'pg_%' AND t.table_type IN ('BASE TABLE','VIEW') ORDER BY c.table_schema,c.table_name,c.ordinal_position`,
      );
      const tables: Catalog["tables"] = [];
      for (const row of result.rows) {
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
    return this.transaction(credential, async (client) => {
      const result = await client.query(compiled.text, compiled.values);
      const rows = result.rows.slice(0, compiled.limit);
      return {
        columns: result.fields.map((f) => f.name),
        rows,
        rowCount: rows.length,
        truncated: result.rows.length > compiled.limit,
      };
    });
  }
}
