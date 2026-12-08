import { test } from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { MariaDBExecutor } from "../apps/server/src/data/mysql.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import {
  classifyFailure,
  DataSourceFailure,
} from "../apps/server/src/data/failure.js";

test("MariaDB URI routing is explicit and diagnostics use vendor-specific timeout code", () => {
  const executor = new MariaDBExecutor();
  executor.validateConnection(
    "mariadb://reader:secret@localhost/db?tls=disabled",
  );
  for (const uri of [
    "mysql://reader:secret@localhost/db",
    "mariadb://reader:secret@localhost/db?multipleStatements=true",
    "mariadb://reader:secret@localhost/db?tls=disabled&tls=verify",
    "mariadb://reader:secret@localhost/",
  ]) {
    assert.throws(
      () => executor.validateConnection(uri),
      (e) => !String(e).includes("secret") && String(e).includes("Use mariadb"),
    );
  }
  assert.equal(classifyFailure("mariadb", { errno: 1969 }).reason, "timeout");
  assert.equal(classifyFailure("mysql", { errno: 1969 }).reason, "unknown");
});
const uri = process.env.TEST_MARIADB_URL;
test(
  "real MariaDB exact numerics, read-only role and bounded execution recover after timeout",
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
      port: Number(url.port || 3306),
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
