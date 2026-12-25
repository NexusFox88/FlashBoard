import Database from "better-sqlite3";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ApiError, fail } from "./errors.js";

const version: string = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
export const operationsQuery = z
  .object({
    after: z.coerce
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .default(0),
    stream: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  })
  .strict()
  .refine((q) => !q.after || q.stream !== undefined);
type Action = "query" | "review" | "publish" | "rollback" | "revoke" | "rotate";
type Result = "completed" | "rejected" | "cancelled" | "failed";
export interface Operation {
  action: Action;
  revision?: number;
  result?: Result;
}

// A separate append-only sequence keeps query traffic off the metadata writer.
// Neither SQL, request bodies, bearer values nor error text are serializable here.
export function openOperations(dir: string, keep: number, signingKey: string) {
  const db = new Database(join(dir, "operations.sqlite"));
  try {
    db.pragma("journal_mode = WAL");
    db.exec(`CREATE TABLE IF NOT EXISTS stream (id TEXT PRIMARY KEY, salt TEXT NOT NULL, signing TEXT NOT NULL, high INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, operationId TEXT UNIQUE NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL, version TEXT NOT NULL, revision INTEGER, result TEXT NOT NULL)`);
    const current = db.prepare("SELECT * FROM stream").get() as
      | { id: string; salt: string; signing: string; high: number }
      | undefined;
    const salt = current?.salt ?? randomBytes(32).toString("hex");
    const anon = (kind: string, value: string) =>
      createHmac("sha256", salt)
        .update(kind)
        .update("\0")
        .update(value)
        .digest("hex");
    const signing = anon("signing", signingKey);
    const stream = current?.id ?? randomUUID();
    if (!current)
      db.prepare("INSERT INTO stream VALUES (?,?,?,0)").run(
        stream,
        salt,
        signing,
      );
    const trim = db.prepare(
      "DELETE FROM events WHERE seq <= (SELECT high FROM stream)-?",
    );
    trim.run(keep);
    const next = db.prepare("UPDATE stream SET high=high+1 RETURNING high");
    const insert = db.prepare("INSERT INTO events VALUES (?,?,?,?,?,?,?,?)");
    const append = db.transaction(
      (id: string, actor: string, op: Operation, result: Result) => {
        const { high } = next.get() as { high: number };
        insert.run(
          high,
          id,
          new Date().toISOString(),
          op.action,
          anon("actor", actor),
          version,
          op.revision ?? null,
          op.result ?? result,
        );
        trim.run(keep);
      },
    );
    if (current && current.signing !== signing)
      db.transaction(() => {
        db.prepare("UPDATE stream SET signing=?").run(signing);
        append(randomUUID(), "operator", { action: "rotate" }, "completed");
      })();
    let failed = false;
    return {
      close() {
        if (db.open) db.close();
      },
      record(id: string, actor: string, op: Operation, result: Result) {
        try {
          append(id, actor, op, result);
        } catch {
          failed = true;
          console.error("OPERATIONS_WRITE_FAILED", id);
        }
      },
      page({
        after,
        stream: expected,
        limit,
      }: z.infer<typeof operationsQuery>) {
        if (failed)
          return fail(
            503,
            "OPERATIONS_WRITE_FAILED",
            "Check audit storage and reconcile the operation IDs in the service log.",
          );
        const { high } = db.prepare("SELECT high FROM stream").get() as {
          high: number;
        };
        const events = db
          .prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?")
          .all(after, limit) as { seq: number }[];
        const first =
          (
            db.prepare("SELECT min(seq) AS n FROM events").get() as {
              n: number | null;
            }
          ).n ?? high + 1;
        if (
          (expected && expected !== stream) ||
          after > high ||
          events.length !== Math.min(limit, high - after) ||
          events.some((e, i) => e.seq !== after + i + 1)
        )
          throw new ApiError(
            409,
            "OPERATIONS_GAP",
            "Stream changed or records are missing. Reconcile before resetting the cursor.",
            { stream, first, high },
          );
        return { stream, first, high, next: after + events.length, events };
      },
    };
  } catch (e) {
    db.close();
    throw e;
  }
}
