import { recordStatement } from "./author-diagnostics.js";
import { onDatabaseAbort, databaseSignal } from "./execution-context.js";
import {
  Connection,
  Request,
  TYPES,
  type ConnectionConfiguration,
} from "tedious";
import { parse } from "lossless-json";
import {
  queryOutputFields,
  type Catalog,
  type Dataset,
  type Filter,
  type Query,
  type QueryResult,
} from "@flash_board/schema";
import type { DataExecutor } from "./executor.js";
import { compileQuery } from "./structured-query.js";
import { classifyFailure, DataSourceFailure } from "./failure.js";
import { fail } from "../errors.js";

function config(credential: string): ConnectionConfiguration {
  try {
    const url = new URL(credential);
    const database = decodeURIComponent(url.pathname.slice(1));
    const tls = url.searchParams.get("tls") ?? "verify";
    if (
      url.protocol !== "mssql:" ||
      !url.hostname ||
      !url.username ||
      !database ||
      database.includes("/") ||
      url.hash ||
      !["verify", "trust"].includes(tls) ||
      [...url.searchParams.keys()].some((k) => k !== "tls") ||
      url.searchParams.getAll("tls").length > 1
    )
      throw new Error();
    return {
      server: url.hostname.replace(/^\[|\]$/g, ""),
      authentication: {
        type: "default",
        options: {
          userName: decodeURIComponent(url.username),
          password: decodeURIComponent(url.password),
        },
      },
      options: {
        database,
        port: Number(url.port || 1433),
        encrypt: true,
        trustServerCertificate: tls === "trust",
        connectTimeout: 3000,
        requestTimeout: 5000,
        cancelTimeout: 1000,
        maxRetriesOnTransientErrors: 0,
        enableQuotedIdentifier: true,
        rowCollectionOnDone: false,
        rowCollectionOnRequestCompletion: false,
        useUTC: true,
      },
    };
  } catch {
    return fail(
      400,
      "INVALID_CONNECTION",
      "Use mssql://user:password@host:1433/database with optional tls=verify or tls=trust; other options are not supported",
    );
  }
}

/** Single connection per operation. Consume FOR JSON chunks before any driver buffering. */
async function run(
  credential: string,
  statement: string,
  values: unknown[] = [],
) {
  const connection = new Connection(config(credential));
  let failure: DataSourceFailure | undefined;
  let request: Request | undefined;
  let stop!: (error: unknown) => void;
  let detachAbort = () => {};
  const closed = new Promise<void>((resolve) =>
    connection.once("end", resolve),
  );
  const chunks: string[] = [];
  let bytes = 0;
  const timer = setTimeout(() => {
    failure = new DataSourceFailure("timeout");
    connection.cancel();
    connection.close();
    stop(failure);
  }, 9000);
  try {
    await new Promise<void>((resolve, reject) => {
      stop = reject;
      detachAbort = onDatabaseAbort(() => {
        failure = new DataSourceFailure("cancelled");
        connection.cancel();
        connection.close();
        reject(failure);
      });
      databaseSignal()?.throwIfAborted();
      connection.on("error", reject);
      connection.connect((error) => {
        if (error) return reject(error);
        request = new Request(
          statement + " FOR JSON AUTO, INCLUDE_NULL_VALUES",
          (error) => (error ? reject(error) : resolve()),
        );
        for (const [i, value] of values.entries()) {
          request.addParameter(
            "p" + (i + 1),
            typeof value === "boolean"
              ? TYPES.Bit
              : typeof value === "number"
                ? Number.isSafeInteger(value)
                  ? TYPES.BigInt
                  : TYPES.Float
                : TYPES.NVarChar,
            value,
          );
        }
        request.on("row", (columns) => {
          if (failure) return;
          const chunk = columns[0]?.value;
          if (columns.length !== 1 || typeof chunk !== "string") {
            failure = new DataSourceFailure("unknown");
          } else {
            bytes += Buffer.byteLength(chunk, "utf8");
            if (bytes > 16 * 1024 * 1024)
              failure = new DataSourceFailure("resource_limit");
            else chunks.push(chunk);
          }
          if (failure) {
            connection.cancel();
            connection.close();
            reject(failure);
          }
        });
        connection.execSql(request);
      });
    });
    const rows = parse(chunks.join("") || "[]", undefined, (source) => {
      const value = Number(source);
      return /^-?\d+$/.test(source) && Number.isSafeInteger(value)
        ? value
        : source;
    }) as Record<string, unknown>[];
    if (
      !Array.isArray(rows) ||
      rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))
    )
      throw new DataSourceFailure("unknown");
    if (rows.length > 10000) throw new DataSourceFailure("resource_limit");
    return rows;
  } catch (error) {
    throw failure ?? classifyFailure("mssql", error);
  } finally {
    detachAbort();
    clearTimeout(timer);
    connection.close();
    await closed;
  }
}

export class MSSQLExecutor implements DataExecutor {
  validateConnection(credential: string) {
    config(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(query, dataset, filters, "mssql");
  }
  async test(credential: string) {
    await run(credential, "SELECT value FROM (SELECT 1 AS value) AS probe");
  }
  async catalog(credential: string): Promise<Catalog> {
    const rows = await run(
      credential,
      "SELECT TOP (10001) TABLE_SCHEMA AS schema_name, TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA') ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION",
    );
    const tables: Catalog["tables"] = [];
    for (const row of rows) {
      const {
        schema_name: schema,
        table_name: name,
        column_name: column,
        data_type: type,
      } = row;
      if (![schema, name, column, type].every((v) => typeof v === "string"))
        throw new DataSourceFailure("unknown");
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
    const compiled = compileQuery(query, dataset, filters, "mssql");
    recordStatement(compiled);
    const result = await run(credential, compiled.text, compiled.values);
    const rows = result.slice(0, compiled.limit);
    return {
      columns: queryOutputFields(query, dataset.columns),
      rows,
      rowCount: rows.length,
      truncated: result.length > compiled.limit,
    };
  }
}
