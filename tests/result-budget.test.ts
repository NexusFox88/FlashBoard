import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ResultBudget } from "../apps/server/src/data/result-budget.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import { DataSourceFailure } from "../apps/server/src/data/failure.js";
const limited = (e: unknown) =>
  e instanceof DataSourceFailure && e.reason === "resource_limit";
test("result budgets count serialized UTF-8, metadata and aggregate rows", () => {
  const b = new ResultBudget(2, 20);
  b.account(["x"]);
  b.row({ x: "中" });
  assert.throws(() => b.row({ x: "中" }), limited);
  const rows = new ResultBudget(1);
  rows.row({});
  assert.throws(() => rows.row({}), limited);
  const escaped = new ResultBudget(10, 5);
  assert.throws(() => escaped.row("\n\n"), limited);
});
for (const [engine, variable, schema] of [
  ["postgres", "TEST_DATABASE_URL", "public"],
  ["mssql", "TEST_MSSQL_URL", "dbo"],
  ["mysql", "TEST_MYSQL_URL", "flashboard_fixture"],
  ["mariadb", "TEST_MARIADB_URL", "flashboard_fixture"],
  ["tidb", "TEST_TIDB_URL", "flashboard_fixture"],
]) {
  test(
    `real ${engine} stops oversized single and multi-row results, then recovers`,
    { skip: !process.env[variable] },
    async () => {
      const url = new URL(process.env[variable]!);
      if (engine === "mysql" && process.env.TEST_MYSQL_PUBLIC_KEY_PATH)
        url.searchParams.set(
          "serverPublicKey",
          readFileSync(process.env.TEST_MYSQL_PUBLIC_KEY_PATH, "utf8"),
        );
      const uri = url.href;
      const executor = new RoutingExecutor(() => uri);
      for (const table of ["wide_single", "wide_many"]) {
        const dataset = {
          id: "d",
          name: "Large",
          connectionId: "c",
          schema,
          table,
          columns: ["payload"],
        };
        await assert.rejects(
          executor.execute(uri, { datasetId: "d" }, dataset, []),
          limited,
        );
        await executor.test(uri);
      }
      const dataset = {
        id: "d",
        name: "Bounded",
        connectionId: "c",
        schema,
        table: "wide_many",
        columns: ["payload"],
      };
      const result = await executor.execute(
        uri,
        { datasetId: "d", limit: 1 },
        dataset,
        [],
      );
      assert.equal(result.rows.length, 1);
      assert.equal(String(result.rows[0].payload).length, 1000000);
      assert.equal(result.truncated, true);
      assert.equal(
        (await executor.catalog(uri)).tables.some(
          (t) => t.name === "wide_many",
        ),
        true,
      );
    },
  );
}
