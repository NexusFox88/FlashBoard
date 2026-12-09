import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertMySQLWorkflow } from "./assert-mysql-workflow.js";
let uri = process.env.TEST_MYSQL_URL;
if (uri && process.env.TEST_MYSQL_PUBLIC_KEY_PATH) {
  const url = new URL(uri);
  url.searchParams.set(
    "serverPublicKey",
    readFileSync(process.env.TEST_MYSQL_PUBLIC_KEY_PATH, "utf8"),
  );
  uri = url.href;
}
for (const [engine, connectionUri] of [
  ["mysql", uri],
  ["mariadb", process.env.TEST_MARIADB_URL],
  ["tidb", process.env.TEST_TIDB_URL],
]) {
  test(
    `real ${engine} catalog, time buckets, scoped filtering and export`,
    { skip: !connectionUri },
    async () => {
      await assertMySQLWorkflow(engine!, connectionUri!);
    },
  );
}

test("MySQL URI options cannot enable multiple statements or disable certificate validation implicitly", async () => {
  const { MySQLExecutor } = await import("../apps/server/src/data/mysql.js");
  const executor = new MySQLExecutor();
  for (const uri of [
    "mysql://user:secret@localhost/db?multipleStatements=true",
    "mysql://user:secret@localhost/db?tls=disabled&tls=verify",
    "mysql://user:secret@localhost/db?tls=ignore",
    "mysql://user:secret@localhost/",
  ]) {
    assert.throws(
      () => executor.validateConnection(uri),
      (e: unknown) =>
        !String(e).includes("secret") && String(e).includes("Use mysql"),
    );
  }
});
