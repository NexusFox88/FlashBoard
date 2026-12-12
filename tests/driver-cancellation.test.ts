import test from "node:test";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { databaseExecution } from "../apps/server/src/data/execution-context.js";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import { DuckDBExecutor } from "../apps/server/src/data/duckdb.js";
import { PostgresExecutor } from "../apps/server/src/data/postgres.js";
import { MySQLExecutor } from "../apps/server/src/data/mysql.js";
import type { BoundStatement } from "../apps/server/src/data/sql-authoring.js";
async function cancelReal(
  executor: {
    executeStatement(uri: string, sql: BoundStatement): Promise<unknown>;
  },
  uri: string,
  text: string,
) {
  const controller = new AbortController();
  const start = performance.now();
  const pending = databaseExecution.run(controller.signal, () =>
    executor.executeStatement(uri, { text, values: [], limit: 1 }),
  );
  const timer = setTimeout(() => controller.abort(), 200);
  try {
    await assert.rejects(pending);
  } finally {
    clearTimeout(timer);
  }
  assert.ok(
    performance.now() - start < 4000,
    "cancel should finish before the query deadline",
  );
  const result = (await executor.executeStatement(uri, {
    text: "SELECT 7 AS total",
    values: [],
    limit: 1,
  })) as { rows: { total: unknown }[] };
  assert.equal(
    Number(result.rows[0]!.total),
    7,
    "new connection recovers after cancellation",
  );
}
test("real SQLite worker terminates and DuckDB interrupts on cancellation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-cancel-drivers-"));
  try {
    const sqlite = join(dir, "data.db"),
      duck = join(dir, "data.duckdb");
    const db = new Database(sqlite);
    db.exec("CREATE TABLE source(id INT)");
    db.close();
    const instance = await DuckDBInstance.create(duck);
    instance.closeSync();
    await cancelReal(
      new SQLiteExecutor(),
      `sqlite://${sqlite}`,
      "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<100000000) SELECT sum(x) AS total FROM n",
    );
    await cancelReal(
      new DuckDBExecutor(),
      `duckdb://${duck}`,
      "SELECT sum(i*j) AS total FROM range(1000000) a(i) CROSS JOIN range(1000000) b(j)",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
for (const [engine, variable] of [
  ["postgres", "TEST_DATABASE_URL"],
  ["mysql", "TEST_MYSQL_URL"],
  ["mariadb", "TEST_MARIADB_URL"],
] as const) {
  test(
    `real ${engine} query disconnects on cancellation and recovers`,
    { skip: !process.env[variable] },
    async () => {
      const executor =
        engine === "postgres"
          ? new PostgresExecutor()
          : new MySQLExecutor(engine);
      await cancelReal(
        executor,
        process.env[variable]!,
        engine === "postgres"
          ? "SELECT pg_sleep(4)"
          : "SELECT SLEEP(4) AS slept",
      );
    },
  );
}

test("PostgreSQL cancellation during the authentication handshake settles instead of retaining admission forever", async () => {
  const { createServer } = await import("node:net");
  let entered!: () => void;
  const startup = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const sockets = new Set<import("node:net").Socket>();
  // Accept the real driver's startup packet, but never complete authentication.
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.once("data", entered);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const query = databaseExecution.run(controller.signal, () =>
      new PostgresExecutor().test(
        `postgresql://fixture:fixture@127.0.0.1:${port}/fixture`,
      ),
    );
    await startup;
    controller.abort();
    await assert.rejects(
      Promise.race([
        query,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Cancelled handshake never settled")),
            1000,
          );
        }),
      ]),
      (error: unknown) =>
        error instanceof Error &&
        "reason" in error &&
        error.reason === "cancelled",
    );
    assert.equal(
      sockets.size,
      0,
      "adapter waits for connection cleanup before releasing its slot",
    );
  } finally {
    clearTimeout(timer);
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
