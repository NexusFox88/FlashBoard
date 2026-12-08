import { test } from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { TiDBExecutor } from "../apps/server/src/data/mysql.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import {
  classifyFailure,
  DataSourceFailure,
} from "../apps/server/src/data/failure.js";

test("TiDB URI routing is explicit and diagnostics use MySQL-compatible codes", () => {
  const executor = new TiDBExecutor();
  executor.validateConnection("tidb://reader:secret@localhost/db?tls=disabled");
  for (const uri of [
    "mysql://reader:secret@localhost/db",
    "tidb://reader:secret@localhost/db?multipleStatements=true",
    "tidb://reader:secret@localhost/db?tls=disabled&tls=verify",
    "tidb://reader:secret@localhost/",
  ]) {
    assert.throws(
      () => executor.validateConnection(uri),
      (e) => !String(e).includes("secret") && String(e).includes("Use tidb"),
    );
  }
  assert.equal(
    classifyFailure("tidb", { code: "ER_QUERY_TIMEOUT" }).reason,
    "timeout",
  );
  assert.equal(classifyFailure("mysql", { errno: 1969 }).reason, "unknown");
});
const uri = process.env.TEST_TIDB_URL;
test(
  "real TiDB exact numerics, read-only role and bounded execution recover after timeout",
  { skip: !uri },
  async () => {
    const executor = new RoutingExecutor(() => uri!);
    const dataset = {
      id: "d",
      name: "Exact",
      connectionId: "c",
      schema: "flashboard_fixture",
      table: "exact_values",
      columns: ["id", "amount"],
    };
    const result = await executor.execute(
      uri!,
      { datasetId: "d" },
      dataset,
      [],
    );
    assert.equal(result.rows[0].id, "9007199254740993");
    assert.equal(result.rows[0].amount, "12345678901234567890.123456789");
    const start = Date.now();
    await assert.rejects(
      executor.execute(
        uri!,
        { datasetId: "slow" },
        { ...dataset, id: "slow", table: "slow_query", columns: ["value"] },
        [],
      ),
      (e) => e instanceof DataSourceFailure && e.reason === "timeout",
    );
    assert.ok(Date.now() - start < 10000, "operation has a bounded deadline");
    await executor.test(uri!);
    const url = new URL(uri!);
    const c = await mysql.createConnection({
      host: url.hostname,
      port: Number(url.port || 4000),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: "flashboard_fixture",
    });
    try {
      await assert.rejects(
        c.execute("DELETE FROM exact_values"),
        (e: unknown) =>
          (e as { code: string }).code === "ER_TABLEACCESS_DENIED_ERROR",
      );
    } finally {
      await c.end();
    }
  },
);
