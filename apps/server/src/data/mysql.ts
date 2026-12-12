import { recordStatement } from "./author-diagnostics.js";
import { onDatabaseAbort, databaseSignal } from "./execution-context.js";
import type { BoundStatement } from "./sql-authoring.js";
import { ResultBudget } from "./result-budget.js";
import { DataSourceFailure } from "./failure.js";
import mysql, {
  type Connection,
  type RowDataPacket,
  type FieldPacket,
  type ConnectionOptions,
} from "mysql2";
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

export class MySQLExecutor implements DataExecutor {
  get sqlDialect() {
    return this.engine === "doris"
      ? ("doris" as const)
      : this.engine === "starrocks"
        ? ("starrocks" as const)
        : ("mysql" as const);
  }
  constructor(
    private readonly engine:
      | "mysql"
      | "mariadb"
      | "tidb"
      | "starrocks"
      | "doris" = "mysql",
  ) {}
  private options(credential: string): ConnectionOptions {
    try {
      const url = new URL(credential);
      const parameters = [...url.searchParams];
      if (
        url.protocol !== `${this.engine}:` ||
        !url.hostname ||
        !url.username ||
        url.hash ||
        new Set(parameters.map(([key]) => key)).size !== parameters.length ||
        parameters.some(
          ([k, v]) =>
            !(
              (k === "tls" && ["verify", "disabled"].includes(v)) ||
              (k === "serverPublicKey" &&
                v.startsWith("-----BEGIN PUBLIC KEY-----"))
            ),
        )
      )
        throw new Error();
      const database = decodeURIComponent(url.pathname.slice(1));
      if (!database || database.includes("/")) throw new Error();
      return {
        host: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port
          ? Number(url.port)
          : this.engine === "tidb"
            ? 4000
            : this.engine === "starrocks" || this.engine === "doris"
              ? 9030
              : 3306,
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database,
        serverPublicKey: url.searchParams.get("serverPublicKey") ?? undefined,
        ssl:
          url.searchParams.get("tls") === "disabled"
            ? undefined
            : { rejectUnauthorized: true, verifyIdentity: true },
        connectTimeout: 3000,
        multipleStatements: false,
        timezone: "Z",
        dateStrings: true,
        supportBigNumbers: true,
        bigNumberStrings: true,
        decimalNumbers: false,
      };
    } catch {
      return fail(
        400,
        "INVALID_CONNECTION",
        `Use ${this.engine}://user:password@host/database with optional tls=verify or tls=disabled`,
      );
    }
  }
  validateConnection(credential: string) {
    this.options(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    compileQuery(
      query,
      dataset,
      filters,
      this.engine === "doris"
        ? "doris"
        : this.engine === "starrocks"
          ? "starrocks"
          : "mysql",
    );
  }
  private async transaction<T>(
    credential: string,
    operation: (connection: Connection) => Promise<T>,
  ): Promise<T> {
    const connection = mysql.createConnection(this.options(credential));
    connection.on("error", () => {});
    let rejectAbort!: (error: DataSourceFailure) => void;
    const aborted = new Promise<never>((_, reject) => {
      rejectAbort = reject;
    });
    void aborted.catch(() => {});
    const detachAbort = onDatabaseAbort(() => {
      connection.destroy();
      rejectAbort(new DataSourceFailure("cancelled"));
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([connection.promise().connect(), aborted]);
      databaseSignal()?.throwIfAborted();
      // Client timeout bounds the caller; the server limit bounds SELECT execution.
      const work = async () => {
        await connection
          .promise()
          .query(
            this.engine === "starrocks" || this.engine === "doris"
              ? "SET SESSION query_timeout = 5"
              : this.engine === "mariadb"
                ? "SET SESSION max_statement_time = 5"
                : "SET SESSION MAX_EXECUTION_TIME = 5000",
          );
        await connection.promise().query("SET SESSION time_zone = '+00:00'");
        // StarRocks analytical SELECTs do not use MySQL transactions. For it and
        // TiDB, SELECT-only grants are the write boundary, not compatibility flags.
        if (this.engine === "starrocks" || this.engine === "doris") {
          await connection
            .promise()
            .query(
              this.engine === "doris"
                ? "SET SESSION exec_mem_limit = 268435456"
                : "SET SESSION query_mem_limit = 268435456",
            );
        } else {
          await connection
            .promise()
            .query(
              this.engine === "tidb"
                ? "START TRANSACTION"
                : "START TRANSACTION READ ONLY",
            );
        }
        const result = await operation(connection);
        if (this.engine !== "starrocks" && this.engine !== "doris")
          await connection.promise().query("COMMIT");
        return result;
      };
      return await Promise.race([
        aborted,
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            connection.destroy();
            reject(new DataSourceFailure("timeout"));
          }, 6000);
        }),
      ]);
    } finally {
      detachAbort();
      clearTimeout(timer);
      connection.destroy();
    }
  }
  private collect(
    connection: Connection,
    text: string,
    values: (string | number | boolean | null)[] = [],
  ) {
    return new Promise<{
      rows: RowDataPacket[];
      columns: string[];
      fields: FieldPacket[];
    }>((resolve, reject) => {
      const budget = new ResultBudget();
      const rows: RowDataPacket[] = [];
      let nativeFields: FieldPacket[] = [];
      let columns: string[] = [],
        stopped = false;
      const abort = (error: unknown) => {
        if (stopped) return;
        stopped = true;
        reject(error);
        connection.destroy();
      };
      // No callback: mysql2 emits rows instead of retaining the complete result.
      const statement = connection.execute(text, values);
      statement.on("error", abort);
      statement.on("fields", (fields: unknown) => {
        if (stopped) return;
        try {
          // mysql2 emits FieldPacket[]; its event declaration incorrectly says FieldPacket.
          nativeFields = fields as FieldPacket[];
          columns = nativeFields.map((f) => f.name);
          budget.account(columns);
        } catch (error) {
          abort(error);
        }
      });
      statement.on("result", (row) => {
        if (stopped) return;
        try {
          budget.row(row);
          rows.push(row as RowDataPacket);
        } catch (error) {
          abort(error);
        }
      });
      statement.on("end", () => {
        if (!stopped) {
          stopped = true;
          resolve({ rows, columns, fields: nativeFields });
        }
      });
    });
  }
  async test(credential: string) {
    await this.transaction(credential, async (c) => {
      await this.collect(c, "SELECT 1");
    });
  }
  async catalog(credential: string): Promise<Catalog> {
    return this.transaction(credential, async (c) => {
      const { rows } = await this.collect(
        c,
        "SELECT TABLE_SCHEMA AS db_schema, TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION",
      );
      const tables: Catalog["tables"] = [];
      for (const row of rows) {
        const schema = String(row.db_schema),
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
    const compiled = compileQuery(
      query,
      dataset,
      filters,
      this.engine === "doris"
        ? "doris"
        : this.engine === "starrocks"
          ? "starrocks"
          : "mysql",
    );
    return this.executeStatement(credential, compiled);
  }
  async executeStatement(
    credential: string,
    compiled: BoundStatement,
  ): Promise<StatementResult> {
    recordStatement(compiled);
    return this.transaction(credential, async (c) => {
      const {
        rows: all,
        columns,
        fields,
      } = await this.collect(
        c,
        compiled.text,
        compiled.values as (string | number | boolean | null)[],
      );
      const rows = all.slice(0, compiled.limit);
      return {
        columns,
        ...(compiled.describe
          ? {
              fields: fields.map((field) => {
                const typeCode = field.columnType ?? field.type;
                const typeName =
                  typeCode === undefined
                    ? undefined
                    : (mysql.Types as unknown as Record<number, string>)[
                        typeCode
                      ];
                // Preserve wire precision, charset and signedness rather than claiming a portable logical type.
                const flags =
                  typeof field.flags === "number" ? field.flags : undefined;
                return {
                  name: field.name,
                  databaseType: typeName
                    ? `${typeName}(length=${field.columnLength ?? field.length ?? "?"},decimals=${field.decimals},charset=${field.characterSet ?? field.charsetNr ?? "?"},unsigned=${flags === undefined ? "?" : !!(flags & 32)})${field.extendedTypeName ? `:${field.extendedTypeName}` : ""}`
                    : null,
                  nullable: flags === undefined ? null : !(flags & 1),
                };
              }),
            }
          : {}),
        rows,
        rowCount: rows.length,
        truncated: all.length > compiled.limit,
      };
    });
  }
}

/** Separate scheme and server timeout; only the tested SQL subset is shared. */
export class MariaDBExecutor extends MySQLExecutor {
  constructor() {
    super("mariadb");
  }
}

/** TiDB uses MySQL transport; grants, not transaction mode, enforce read-only access. */
export class TiDBExecutor extends MySQLExecutor {
  constructor() {
    super("tidb");
  }
}

/** MySQL wire transport with StarRocks session limits and independent SQL syntax. */
export class StarRocksExecutor extends MySQLExecutor {
  constructor() {
    super("starrocks");
  }
}

/** Doris analytical SELECTs use their own session limits and dialect. */
export class DorisExecutor extends MySQLExecutor {
  constructor() {
    super("doris");
  }
}
