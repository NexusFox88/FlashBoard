import { assertPagination } from "./assert-pagination.js";
import { assertExclusions } from "./assert-exclusions.js";
import { assertAggregates } from "./assert-aggregates.js";
import { assertNullOrdering } from "./assert-null-order.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";

test("real SQLite catalog, aggregates, time buckets and scoped embedding use default connector routing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-sqlite-"));
  const path = join(dir, "analytics.sqlite");
  const writer = new Database(path);
  writer.exec(
    "CREATE TABLE events (country TEXT, amount INTEGER, occurred_at TEXT, tenant TEXT); INSERT INTO events VALUES ('US',1200,'2026-01-01','alpha'),('CN',1800,'2026-02-01','alpha'),('US',99000,'2026-02-01','beta'),('US',0,NULL,'alpha')",
  );
  writer.close();
  const config = {
    dataDir: join(dir, "metadata"),
    port: 0,
    publicAppUrl: "http://localhost:4173",
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
  };
  const server = await createServer(config);
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = createClient({ baseUrl, token: config.adminToken });
    assert.ok((await client.listConnectors()).some((c) => c.id === "sqlite"));
    await assert.rejects(
      client.createConnection({
        name: "Unknown",
        connectionString: "unregistered://secret",
      }),
      (e: unknown) =>
        e instanceof ApiError && e.code === "UNSUPPORTED_CONNECTOR",
    );
    const connection = await client.createConnection({
      name: "Embedded warehouse",
      connectionString: "sqlite://" + path,
    });
    assert.equal(
      (await client.getConnectionConnector(connection.id)).id,
      "sqlite",
    );
    await client.testConnection(connection.id);
    assert.ok(
      (await client.catalog(connection.id)).tables.some(
        (t) => t.name === "events",
      ),
    );
    const dataset = await client.createDataset({
      name: "Events",
      connectionId: connection.id,
      schema: "main",
      table: "events",
      columns: ["country", "amount", "occurred_at", "tenant"],
    });
    assert.equal((await client.checkDataset(dataset.id)).status, "ok");
    await assertNullOrdering(client, dataset.id);
    await assertExclusions(client, baseUrl, dataset.id, "tenant");
    await assertPagination(client, baseUrl, dataset.id, "tenant");
    await assertAggregates(client, baseUrl, dataset.id, "tenant", {
      sum: 3000,
      dates: 2,
    });
    const saved = await client.createDashboard({
      title: "Revenue",
      filters: [{ field: "country", type: "text", label: "Country" }],
      charts: [
        {
          id: "monthly",
          title: "Monthly",
          type: "line",
          x: "period",
          y: "total",
          query: {
            datasetId: dataset.id,
            timeDimensions: [
              { field: "occurred_at", grain: "month", as: "period" },
            ],
            filters: [{ field: "occurred_at", op: "neq", value: null }],
            metrics: [{ field: "amount", op: "sum", as: "total" }],
            orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
          },
        },
      ],
    });
    const session = await client.createEmbed(saved.id, {
      allowedOrigins: [config.publicAppUrl],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    });
    const viewer = createClient({
      baseUrl,
      token: session.token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", config.publicAppUrl);
        return fetch(url, { ...init, headers });
      },
    });
    const result = await viewer.queryChart(saved.id, "monthly");
    assert.equal(result.rows.length, 2);
    assert.equal(
      result.rows.reduce((sum, r) => sum + Number(r.total), 0),
      3000,
    );
    assert.match(String(result.rows[0].period), /^2026-01-01/);
    const filtered = await viewer.queryChart(saved.id, "monthly", [
      { field: "country", op: "eq", value: "US" },
    ]);
    assert.equal(Number(filtered.rows[0].total), 1200);
    assert.equal(
      (
        await viewer.queryChart(saved.id, "monthly", [
          { field: "country", op: "eq", value: "US' OR 1=1 --" },
        ])
      ).rowCount,
      0,
    );
    const limited = await client.query({ datasetId: dataset.id, limit: 1 });
    assert.equal(limited.rowCount, 1);
    assert.equal(limited.truncated, true);
    const exported = await viewer.exportChart(saved.id, "monthly");
    assert.ok(!exported.content.includes("99000"));
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("SQLite subprocess preserves integers, rejects writes, bounds output and terminates native queries", async () => {
  const { runSQLite, SQLiteExecutor } = await import(
    "../apps/server/src/data/sqlite.js"
  );
  const dir = await mkdtemp(join(tmpdir(), "flashboard-sqlite-limits-"));
  const path = join(dir, "data.db");
  const db = new Database(path);
  db.exec(
    "CREATE TABLE exact_values (id INTEGER, amount TEXT, flag INTEGER); INSERT INTO exact_values VALUES (9007199254740993, '12345678901234567890.123456789', 1)",
  );
  db.close();
  try {
    const result = await runSQLite({
      path,
      kind: "query",
      text: "SELECT * FROM exact_values WHERE flag = ?",
      values: [true],
    });
    assert.ok("rows" in result);
    assert.equal(result.rows[0].id, "9007199254740993");
    assert.equal(result.rows[0].amount, "12345678901234567890.123456789");
    await assert.rejects(
      runSQLite({ path, kind: "query", text: "DELETE FROM exact_values" }),
    );
    assert.equal(
      (
        (await runSQLite({
          path,
          kind: "query",
          text: "SELECT count(*) AS n FROM exact_values",
        })) as { rows: Record<string, unknown>[] }
      ).rows[0].n,
      1,
    );
    await assert.rejects(
      runSQLite({
        path,
        kind: "query",
        text: "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<10001) SELECT x FROM n",
      }),
      (e) => (e as { reason: string }).reason === "resource_limit",
    );
    await assert.rejects(
      runSQLite({
        path,
        kind: "query",
        text: "SELECT hex(zeroblob(9000000)) AS oversized",
      }),
      (e) => (e as { reason: string }).reason === "resource_limit",
    );
    let heartbeats = 0;
    const timer = setInterval(() => heartbeats++, 20);
    try {
      await assert.rejects(
        runSQLite(
          {
            path,
            kind: "query",
            text: "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1000000000) SELECT sum(x) FROM n",
          },
          1000,
        ),
        (e) => (e as { reason: string }).reason === "timeout",
      );
    } finally {
      clearInterval(timer);
    }
    assert.ok(
      heartbeats > 2,
      "API loop remains responsive during native query",
    );
    await runSQLite({ path, kind: "query", text: "SELECT 1" });
    await assert.rejects(
      runSQLite({
        path,
        kind: "query",
        text: 'SELECT "missing_column" FROM exact_values',
      }),
    );
    const nonfinite = await runSQLite({
      path,
      kind: "query",
      text: "SELECT 1e999 AS positive, -1e999 AS negative",
    });
    assert.ok("rows" in nonfinite);
    assert.equal(nonfinite.rows[0].positive, "Infinity");
    assert.equal(nonfinite.rows[0].negative, "-Infinity");
    const executor = new SQLiteExecutor();
    for (const uri of [
      "sqlite://remote/data.db",
      "sqlite:///data.db?mode=rw",
      "sqlite:///data.db#secret",
    ])
      assert.throws(
        () => executor.validateConnection(uri),
        (e) => !String(e).includes("secret"),
      );
    await assert.rejects(executor.test("sqlite://" + join(dir, "missing.db")));
    const { access } = await import("node:fs/promises");
    await assert.rejects(access(join(dir, "missing.db")));
    for (const [grain, expected] of [
      ["hour", "2026-01-31 23:00:00"],
      ["day", "2026-01-31 00:00:00"],
      ["week", "2026-01-26 00:00:00"],
      ["month", "2026-01-01 00:00:00"],
      ["quarter", "2026-01-01 00:00:00"],
      ["year", "2026-01-01 00:00:00"],
    ] as const) {
      const { compileQuery } = await import(
        "../apps/server/src/data/structured-query.js"
      );
      const writer = new Database(path);
      writer.exec("CREATE TABLE IF NOT EXISTS dates (time TEXT)");
      writer.exec(
        "DELETE FROM dates; INSERT INTO dates VALUES ('2026-02-01T01:30:00+02:00')",
      );
      writer.close();
      const compiled = compileQuery(
        {
          datasetId: "d",
          timeDimensions: [{ field: "time", grain, as: "bucket" }],
          metrics: [{ op: "count", as: "n" }],
        },
        {
          id: "d",
          name: "D",
          connectionId: "c",
          schema: "main",
          table: "dates",
          columns: ["time"],
        },
        [],
        "sqlite",
      );
      const result = await runSQLite({
        path,
        kind: "query",
        text: compiled.text,
        values: compiled.values,
      });
      assert.ok("rows" in result);
      assert.equal(result.rows[0].bucket, expected);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
