import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import {
  createServer,
  compileQuery,
  sqlDialects,
  type SqlDialect,
  type DataExecutor,
} from "../apps/server/dist/index.js";
import { createClient, ApiError } from "@flash_board/client";
import type { Query, Filter } from "@flash_board/schema";

// A trusted test adapter demonstrates a new placeholder convention without core dispatch edits.
const named: SqlDialect = {
  ...sqlDialects.sqlite,
  parameter: (index) => `@value${index}`,
};
test("custom dialect reuses validation, scoped aggregates and paging through HTTP on a real SQL engine", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-dialect-"));
  const db = new Database(":memory:");
  db.exec(
    "CREATE TABLE events (tenant TEXT, country TEXT, amount INTEGER, occurred_at TEXT); INSERT INTO events VALUES ('alpha','US',10,'2026-01-01'),('alpha','CN',20,'2026-02-01'),('beta','US',90000,'2026-01-01'); PRAGMA query_only=ON",
  );
  let executions = 0;
  const executor: DataExecutor = {
    validateConnection(value) {
      assert.equal(value, "named-sqlite://fixture");
    },
    validateQuery(query, dataset, filters = []) {
      compileQuery(query, dataset, filters, named);
    },
    async test() {
      db.prepare("SELECT 1").get();
    },
    async catalog() {
      return {
        tables: [
          {
            schema: "main",
            name: "events",
            columns: ["tenant", "country", "amount", "occurred_at"].map(
              (name) => ({
                name,
                type: name === "amount" ? "integer" : "text",
              }),
            ),
          },
        ],
      };
    },
    async execute(_credential, query, dataset, filters) {
      const compiled = compileQuery(query, dataset, filters, named);
      const bindings = Object.fromEntries(
        compiled.values.map((value, i) => ["value" + (i + 1), value]),
      );
      const statement = db.prepare(compiled.text);
      assert.equal(statement.readonly, true);
      executions++;
      const result = statement.all(bindings) as Record<string, unknown>[];
      const rows = result.slice(0, compiled.limit);
      return {
        columns: statement.columns().map((c) => c.name),
        rows,
        rowCount: rows.length,
        truncated: result.length > compiled.limit,
      };
    },
  };
  const adminToken = randomBytes(32).toString("hex");
  const origin = "http://localhost:4173";
  const server = await createServer(
    {
      dataDir: dir,
      port: 0,
      publicAppUrl: origin,
      adminToken,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
    },
    { executor },
  );
  try {
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const admin = createClient({ baseUrl, token: adminToken });
    const connection = await admin.createConnection({
      name: "Custom dialect",
      connectionString: "named-sqlite://fixture",
    });
    const dataset = await admin.createDataset({
      name: "Events",
      connectionId: connection.id,
      schema: "main",
      table: "events",
      columns: ["tenant", "country", "amount", "occurred_at"],
    });
    const query: Query = {
      datasetId: dataset.id,
      timeDimensions: [{ field: "occurred_at", grain: "month", as: "month" }],
      metrics: [
        { op: "sum", field: "amount", as: "total" },
        {
          op: "sum",
          field: "amount",
          as: "us",
          filters: [{ field: "country", op: "eq", value: "US" }],
        },
      ],
      ratios: [
        { numerator: "us", denominator: "total", as: "share", scale: 100 },
      ],
      aggregateFilters: [{ field: "total", op: "gt", value: 0 }],
      orderBy: [{ field: "month", direction: "asc", nulls: "last" }],
      limit: 1,
    };
    const dashboard = await admin.createDashboard({
      title: "Named parameters",
      filters: [{ field: "country", label: "Country", type: "text" }],
      charts: [{ id: "monthly", title: "Monthly", type: "table", query }],
    });
    const session = await admin.createEmbed(dashboard.id, {
      allowedOrigins: [origin],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    });
    const viewer = createClient({
      baseUrl,
      token: session.token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", origin);
        return fetch(url, { ...init, headers });
      },
    });
    assert.equal((await viewer.getDashboard(dashboard.id)).id, dashboard.id);
    const first = await viewer.queryChart(dashboard.id, "monthly");
    assert.equal(first.rows[0].total, 10);
    assert.equal(first.rows[0].share, 100);
    assert.equal(first.truncated, true);
    const second = await viewer.queryChart(dashboard.id, "monthly", [], {
      page: 1,
    });
    assert.equal(second.rows[0].total, 20);
    assert.equal(second.rows[0].share, null);
    assert.equal(second.truncated, false);
    assert.equal(
      (
        await viewer.queryChart(dashboard.id, "monthly", [
          { field: "country", op: "eq", value: "US' OR 1=1 --" },
        ])
      ).rowCount,
      0,
    );
    const csv = await viewer.exportChart(dashboard.id, "monthly", [], {
      page: 1,
    });
    assert.ok(csv.content.includes("20"));
    assert.ok(!csv.content.includes("90000"));
    const before = executions;
    await assert.rejects(
      viewer.queryChart(dashboard.id, "monthly", [
        { field: "tenant", op: "eq", value: "beta" },
      ]),
      ApiError,
    );
    await assert.rejects(
      admin.query({ datasetId: dataset.id, dimensions: ["unregistered"] }),
      ApiError,
    );
    assert.equal(executions, before);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("built-in dialects are immutable and compiler rejects invalid authorization predicates", () => {
  assert.ok(Object.isFrozen(sqlDialects));
  for (const dialect of Object.values(sqlDialects))
    assert.ok(Object.isFrozen(dialect));
  const dataset = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "main",
    table: "events",
    columns: ["tenant"],
  };
  assert.throws(() =>
    compileQuery(
      { datasetId: "d" },
      dataset,
      [
        {
          field: "tenant",
          op: "unexpected",
          value: "secret",
        } as unknown as Filter,
      ],
      named,
    ),
  );
  assert.throws(
    () =>
      compileQuery({ datasetId: "d" }, dataset, [], "constructor" as "sqlite"),
    /Unknown SQL dialect/,
  );
  assert.throws(
    () => compileQuery({ datasetId: "d" }, dataset, [], "missing" as "sqlite"),
    /Unknown SQL dialect/,
  );
});
