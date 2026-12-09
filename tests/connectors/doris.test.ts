import { DorisExecutor } from "../../apps/server/src/data/mysql.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { assertMySQLWorkflow } from "../assert-mysql-workflow.js";
import { RoutingExecutor } from "../../apps/server/src/data/registry.js";
import {
  DataSourceFailure,
  classifyFailure,
} from "../../apps/server/src/data/failure.js";
const uri = process.env.TEST_DORIS_URL;
if (!uri)
  throw new Error("TEST_DORIS_URL required for the dedicated Doris suite");
test("Doris direct adapter connection diagnostics", async () => {
  try {
    await new DorisExecutor().test(uri);
  } catch (error) {
    const e = error as {
      name?: string;
      code?: string;
      errno?: number;
      sqlState?: string;
      stack?: string;
    };
    throw new Error(
      JSON.stringify({
        name: e.name,
        code: e.code,
        errno: e.errno,
        sqlState: e.sqlState,
        frames: e.stack?.split("\n").slice(1, 5),
      }),
    );
  }
});
test("real Doris catalog, joined/scoped BI, expressions, aggregates, time grains and export", async () => {
  await assertMySQLWorkflow("doris", uri);
});
test("Doris exact results, denied writes, byte bounds and recovery", async () => {
  const executor = new RoutingExecutor(() => uri);
  const dataset = {
    id: "d",
    name: "Exact",
    connectionId: "c",
    schema: "flashboard_fixture",
    table: "exact_values",
    columns: ["id", "amount"],
  };
  const result = await executor.execute(uri, { datasetId: "d" }, dataset, []);
  assert.equal(result.rows[0].id, "9007199254740993");
  assert.equal(result.rows[0].amount, "12345678901234567890.123456789");
  const average = await executor.execute(
    uri,
    {
      datasetId: "d",
      metrics: [{ field: "amount", op: "avg", as: "average" }],
    },
    { ...dataset, table: "average_values" },
    [],
  );
  assert.equal(average.rows[0].average, "1016.6666");
  await assert.rejects(
    executor.execute(
      uri,
      { datasetId: "d" },
      { ...dataset, table: "wide_many", columns: ["payload"] },
      [],
    ),
    (error) =>
      error instanceof DataSourceFailure && error.reason === "resource_limit",
  );
  await executor.test(uri);
  const url = new URL(uri);
  const c = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 9030),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: "flashboard_fixture",
  });
  try {
    await c.query("SELECT id FROM exact_values LIMIT 1");
    await assert.rejects(
      c.query("DELETE FROM exact_values WHERE id = 9007199254740993"),
      (error: unknown) =>
        (error as { errno?: number }).errno === 1105 &&
        /LOAD command denied to user/.test(String(error)) &&
        classifyFailure("doris", error).reason === "unknown",
    );
    const [unchanged] = await c.query("SELECT id FROM exact_values");
    assert.equal((unchanged as unknown[]).length, 1);
  } finally {
    await c.end();
  }
  const started = Date.now();
  await assert.rejects(
    executor.execute(
      uri,
      { datasetId: "d" },
      { ...dataset, table: "slow_query", columns: ["value"] },
      [],
    ),
  );
  const elapsed = Date.now() - started;
  assert.ok(
    elapsed >= 4000 && elapsed < 10000,
    "real slow query reaches its bounded deadline",
  );
  await executor.test(uri);
});

test("Doris generic missing-source errors remain unknown without exposing driver details", async () => {
  const executor = new RoutingExecutor(() => uri);
  await assert.rejects(
    executor.execute(
      uri,
      { datasetId: "d" },
      {
        id: "d",
        name: "Absent",
        connectionId: "c",
        schema: "flashboard_fixture",
        table: "missing_source",
        columns: ["amount"],
      },
      [],
    ),
    (error) =>
      error instanceof DataSourceFailure &&
      error.reason === "unknown" &&
      !error.message.includes("missing_source"),
  );
});
