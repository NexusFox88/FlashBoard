import { recordStatement } from "./author-diagnostics.js";
import { onDatabaseAbort, databaseSignal } from "./execution-context.js";
import type { BoundStatement } from "./sql-authoring.js";
import { fork } from "node:child_process";
import { stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type {
  Catalog,
  Dataset,
  Filter,
  Query,
  QueryResult,
  SqlOutputField,
} from "@flash_board/schema";
import type { SQLiteJob, SQLiteReply } from "./sqlite-worker.js";
import type { DataExecutor, StatementResult } from "./executor.js";
import { DataSourceFailure } from "./failure.js";
import { fail } from "../errors.js";
import { compileQuery } from "./structured-query.js";

/** Internal trusted worker boundary, not a raw SQL API. */
export async function runSQLite(job: SQLiteJob, timeoutMs = 6000) {
  if (!(await stat(job.path)).isFile())
    throw new DataSourceFailure("connection");
  return new Promise<
    | Catalog
    | {
        columns: string[];
        rows: Record<string, unknown>[];
        fields?: SqlOutputField[];
      }
  >((resolve, reject) => {
    const child = fork(
      new URL("../../dist/data/sqlite-worker.js", import.meta.url),
      [],
      {
        execArgv: ["--max-old-space-size=128"],
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      },
    );
    const detachAbort = onDatabaseAbort(() => {
      child.kill("SIGKILL");
    });
    let reply: SQLiteReply | undefined,
      timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.once("message", (message) => {
      reply = message as SQLiteReply;
    });
    child.once("error", () => {
      detachAbort();
      clearTimeout(timer);
      reject(new DataSourceFailure("unknown"));
    });
    child.once("exit", (code) => {
      detachAbort();
      clearTimeout(timer);
      if (databaseSignal()?.aborted)
        return reject(new DataSourceFailure("cancelled"));
      if (timedOut) return reject(new DataSourceFailure("timeout"));
      if (code !== 0 || !reply) return reject(new DataSourceFailure("unknown"));
      if (!reply.ok) return reject(new DataSourceFailure(reply.reason));
      resolve(reply.result);
    });
    child.send(job, (error) => {
      if (error) child.kill("SIGKILL");
    });
  });
}
export class SQLiteExecutor implements DataExecutor {
  readonly sqlDialect = "sqlite" as const;
  private path(credential: string) {
    try {
      const url = new URL(credential);
      if (
        url.protocol !== "sqlite:" ||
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
        "Use sqlite:///absolute/path/to/existing.db without URL options",
      );
    }
  }
  validateConnection(credential: string) {
    this.path(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(query, dataset, filters, "sqlite");
  }
  async test(credential: string) {
    await runSQLite({
      path: this.path(credential),
      kind: "query",
      text: "SELECT 1",
    });
  }
  async catalog(credential: string): Promise<Catalog> {
    return (await runSQLite({
      path: this.path(credential),
      kind: "catalog",
    })) as Catalog;
  }
  async execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    filters: Filter[],
  ): Promise<QueryResult> {
    const compiled = compileQuery(query, dataset, filters, "sqlite");
    return this.executeStatement(credential, compiled);
  }
  async executeStatement(
    credential: string,
    compiled: BoundStatement,
  ): Promise<StatementResult> {
    recordStatement(compiled);
    const result = (await runSQLite({
      path: this.path(credential),
      kind: "query",
      text: compiled.text,
      values: compiled.values,
      describe: compiled.describe,
    })) as {
      columns: string[];
      rows: Record<string, unknown>[];
      fields?: SqlOutputField[];
    };
    const rows = result.rows.slice(0, compiled.limit);
    return {
      columns: result.columns,
      ...(result.fields ? { fields: result.fields } : {}),
      rows,
      rowCount: rows.length,
      truncated: result.rows.length > compiled.limit,
    };
  }
}
