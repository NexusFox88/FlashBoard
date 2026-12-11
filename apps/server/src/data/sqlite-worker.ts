import Database from "better-sqlite3";
import type { Catalog, SqlOutputField } from "@flash_board/schema";
export type SQLiteJob = {
  path: string;
  kind: "catalog" | "query";
  text?: string;
  values?: unknown[];
  describe?: boolean;
};
export type SQLiteReply =
  | {
      ok: true;
      result:
        | Catalog
        | {
            columns: string[];
            rows: Record<string, unknown>[];
            fields?: SqlOutputField[];
          };
    }
  | {
      ok: false;
      reason: "unknown" | "resource_limit" | "permission" | "unavailable";
    };
/** Dedicated disposable process: native synchronous queries never block the API loop. */
process.once("message", (job: SQLiteJob) => {
  let db: Database.Database | undefined;
  let reply: SQLiteReply;
  try {
    db = new Database(job.path, {
      readonly: true,
      fileMustExist: true,
      timeout: 3000,
    });
    db.defaultSafeIntegers(true);
    db.pragma("query_only = ON");
    db.pragma("trusted_schema = OFF");
    let bytes = 0,
      count = 0;
    const account = (value: unknown) => {
      bytes += Buffer.byteLength(JSON.stringify(value));
      if (++count > 10000 || bytes > 16 * 1024 * 1024) throw new RangeError();
    };
    if (job.kind === "catalog") {
      const tables: Catalog["tables"] = [];
      for (const row of db
        .prepare(
          "SELECT name FROM pragma_table_list WHERE schema = 'main' AND type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .iterate() as Iterable<{ name: string }>) {
        const columns: Catalog["tables"][number]["columns"] = [];
        for (const col of db
          .prepare(
            "SELECT name, type FROM pragma_table_xinfo(?, 'main') WHERE hidden <> 1 ORDER BY cid",
          )
          .iterate(row.name) as Iterable<{ name: string; type: string }>) {
          account(col);
          columns.push({ name: col.name, type: col.type || "ANY" });
        }
        tables.push({ schema: "main", name: row.name, columns });
      }
      reply = { ok: true, result: { tables } };
    } else {
      const statement = db.prepare(job.text!);
      if (!statement.readonly) throw new Error("read only");
      const metadata = statement.columns();
      const columns = metadata.map((c) => c.name);
      const rows: Record<string, unknown>[] = [];
      const values = (job.values ?? []).map((v) =>
        typeof v === "boolean" ? Number(v) : v,
      );
      for (const raw of statement.iterate(...values) as Iterable<
        Record<string, unknown>
      >) {
        const row = Object.fromEntries(
          Object.entries(raw).map(([key, value]) => [
            key,
            typeof value === "bigint"
              ? value <= BigInt(Number.MAX_SAFE_INTEGER) &&
                value >= BigInt(Number.MIN_SAFE_INTEGER)
                ? Number(value)
                : String(value)
              : typeof value === "number" && !Number.isFinite(value)
                ? String(value)
                : Buffer.isBuffer(value)
                  ? value.toString("base64")
                  : value,
          ]),
        );
        account(row);
        rows.push(row);
      }
      reply = {
        ok: true,
        result: {
          columns,
          rows,
          ...(job.describe
            ? {
                fields: metadata.map((c) => ({
                  name: c.name,
                  databaseType: c.type || null,
                  nullable: null,
                })),
              }
            : {}),
        },
      };
    }
  } catch (error) {
    const code = (error as { code?: string })?.code;
    reply = {
      ok: false,
      reason:
        error instanceof RangeError
          ? "resource_limit"
          : code === "SQLITE_READONLY" || code === "SQLITE_AUTH"
            ? "permission"
            : code === "SQLITE_BUSY" || code === "SQLITE_LOCKED"
              ? "unavailable"
              : "unknown",
    };
  } finally {
    db?.close();
  }
  process.send!(reply, () => process.disconnect());
});
