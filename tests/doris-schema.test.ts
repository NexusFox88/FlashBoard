import { test } from "node:test";
import assert from "node:assert/strict";
import { DorisExecutor } from "../apps/server/src/data/mysql.js";
import { compileQuery } from "../apps/server/src/data/structured-query.js";
test("Doris has an explicit URI and independent bound query dialect", () => {
  const executor = new DorisExecutor();
  executor.validateConnection(
    "doris://reader:private@localhost/db?tls=disabled",
  );
  for (const uri of [
    "mysql://reader:private@localhost/db",
    "doris://reader:private@localhost/db?tls=ignore",
    "doris://reader:private@localhost/db?multipleStatements=true",
    "doris://reader:private@localhost/db?tls=disabled&tls=verify",
  ])
    assert.throws(
      () => executor.validateConnection(uri),
      (error) => !String(error).includes("private"),
    );
  const query = {
    datasetId: "d",
    filters: [{ field: "label", op: "contains" as const, value: "x' OR 1=1" }],
  };
  const compiled = compileQuery(
    query,
    {
      id: "d",
      name: "D",
      connectionId: "c",
      schema: "db",
      table: "t",
      columns: ["label"],
    },
    [],
    "doris",
  );
  assert.ok(compiled.text.includes("instr(") && compiled.text.includes("?"));
  assert.ok(!compiled.text.includes("x' OR 1=1"));
  assert.deepEqual(compiled.values, ["x' OR 1=1"]);
});

test("Doris native timeout and source codes do not infer errors from messages", async () => {
  const { classifyFailure } = await import(
    "../apps/server/src/data/failure.js"
  );
  for (const [errno, reason] of [
    [5024, "timeout"],
    [1051, "source_changed"],
    [1109, "source_changed"],
  ] as const) {
    assert.equal(classifyFailure("doris", { errno }).reason, reason);
    assert.equal(classifyFailure("mysql", { errno }).reason, "unknown");
  }
  assert.equal(
    classifyFailure("doris", {
      errno: 1105,
      message: "timeout permission missing table",
    }).reason,
    "unknown",
  );
});
