import { DataSourceFailure } from "../apps/server/src/data/failure.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { DataExecutor } from "../apps/server/src/data/executor.js";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import type { Filter } from "@flash_board/schema";
import { compileQuery } from "../apps/server/src/data/structured-query.js";

test("HTTP dashboard lifecycle delegates data execution and preserves signed restrictions without PostgreSQL", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-executor-"));
  const calls: { filters: Filter[]; credential: string }[] = [];
  let failExecution = false;
  let typedFailure = false;
  const executor: DataExecutor = {
    validateConnection(value) {
      assert.equal(value, "service://opaque-credential");
    },
    validateQuery(query, dataset, filters = []) {
      assert.equal(dataset.table, "report");
      for (const f of filters) assert.ok(dataset.columns.includes(f.field));
    },
    async test() {},
    async catalog() {
      return {
        tables: [
          {
            schema: "external",
            name: "report",
            columns: [
              { name: "tenant", type: "text" },
              { name: "country", type: "text" },
              { name: "amount", type: "number" },
            ],
          },
        ],
      };
    },
    async execute(credential, query, dataset, filters) {
      calls.push({ credential, filters });
      if (typedFailure) throw new DataSourceFailure("permission");
      if (failExecution)
        throw new Error("secret credential service://opaque-credential");
      return {
        columns: ["amount"],
        rows: [{ amount: 42 }],
        rowCount: 1,
        truncated: false,
        fields: [
          { name: "amount", databaseType: "INTERNAL_TYPE", nullable: false },
        ],
      };
    },
  };
  const admin = randomBytes(32).toString("hex");
  const server = await createServer(
    {
      adminToken: admin,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      dataDir: dir,
      publicAppUrl: "http://localhost:4173",
      port: 0,
    },
    { executor },
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const client = createClient({ baseUrl, token: admin });
    const conn = await client.createConnection({
      name: "Remote engine",
      connectionString: "service://opaque-credential",
    });
    await client.testConnection(conn.id);
    const dataset = await client.createDataset({
      name: "Report",
      connectionId: conn.id,
      schema: "external",
      table: "report",
      columns: ["tenant", "country", "amount"],
    });
    const dashboard = await client.createDashboard({
      title: "Independent engine",
      filters: [{ field: "country", label: "Country", type: "text" }],
      charts: [
        {
          id: "total",
          title: "Amount",
          type: "metric",
          query: {
            datasetId: dataset.id,
            metrics: [{ field: "amount", op: "sum", as: "amount" }],
          },
        },
      ],
    });
    const policy: Filter = { field: "tenant", op: "eq", value: "one" };
    const session = await client.createEmbed(dashboard.id, {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [policy],
    });
    const viewer = createClient({
      baseUrl,
      token: session.token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", "http://localhost:4173");
        return fetch(url, { ...init, headers });
      },
    });
    const country: Filter = { field: "country", op: "eq", value: "US" };
    const result = await viewer.queryChart(dashboard.id, "total", [country]);
    assert.equal(result.rows[0].amount, 42);
    assert.equal(Object.hasOwn(result, "fields"), false);
    assert.deepEqual(calls[0], {
      credential: "service://opaque-credential",
      filters: [country, policy],
    });
    await assert.rejects(
      viewer.queryChart(dashboard.id, "total", [
        { field: "tenant", op: "eq", value: "two" },
      ]),
      ApiError,
    );
    assert.equal(calls.length, 1);
    failExecution = true;
    await assert.rejects(
      viewer.queryChart(dashboard.id, "total"),
      (e: unknown) =>
        e instanceof ApiError &&
        e.code === "DATABASE_ERROR" &&
        !e.message.includes("opaque") &&
        e.databaseFailure?.reason === "unknown" &&
        e.databaseFailure.retryable === false,
    );
    typedFailure = true;
    await assert.rejects(
      viewer.queryChart(dashboard.id, "total"),
      (error: unknown) =>
        error instanceof ApiError &&
        error.code === "DATABASE_ERROR" &&
        error.status === 422 &&
        error.databaseFailure?.reason === "permission" &&
        !JSON.stringify(error).includes("opaque"),
    );
    typedFailure = false;
    failExecution = false;
    assert.equal(
      (await viewer.queryChart(dashboard.id, "total")).rows[0].amount,
      42,
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("PostgreSQL compiler keeps null/IN semantics, aggregate grouping and parameter binding", () => {
  const ds = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: 'odd"schema',
    table: "report",
    columns: ["country", "amount"],
  };
  const result = compileQuery(
    {
      datasetId: "d",
      dimensions: ["country"],
      metrics: [{ field: "amount", op: "sum", as: "total" }],
      filters: [{ field: "country", op: "in", value: ["US", null] }],
      orderBy: [{ field: "total", direction: "desc" }],
      limit: 10,
    },
    ds,
  );
  assert.match(result.text, /"odd""schema"\."report"/);
  assert.match(result.text, /"country" IN \(\$1\) OR "country" IS NULL/);
  assert.match(result.text, /GROUP BY "country" ORDER BY "total" DESC/);
  assert.deepEqual(result.values, ["US", 11]);
  assert.match(
    compileQuery(
      { datasetId: "d", filters: [{ field: "country", op: "in", value: [] }] },
      ds,
    ).text,
    /WHERE FALSE/,
  );
  assert.throws(() =>
    compileQuery({ datasetId: "d", dimensions: ["missing"] }, ds),
  );
});
