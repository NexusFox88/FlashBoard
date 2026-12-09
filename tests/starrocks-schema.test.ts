import { test } from "node:test";
import assert from "node:assert/strict";
import { StarRocksExecutor } from "../apps/server/src/data/mysql.js";
import { classifyFailure } from "../apps/server/src/data/failure.js";
import { compileQuery } from "../apps/server/src/data/structured-query.js";
test("StarRocks has an explicit URI and independent bound query dialect", () => {
  const executor = new StarRocksExecutor();
  executor.validateConnection(
    "starrocks://reader:private@localhost/db?tls=disabled",
  );
  for (const uri of [
    "mysql://reader:private@localhost/db",
    "starrocks://reader:private@localhost/db?tls=ignore",
    "starrocks://reader:private@localhost/db?multipleStatements=true",
    "starrocks://reader:private@localhost/db?tls=disabled&tls=verify",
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
    "starrocks",
  );
  assert.ok(compiled.text.includes("instr(") && compiled.text.includes("?"));
  assert.ok(!compiled.text.includes("x' OR 1=1"));
  assert.deepEqual(compiled.values, ["x' OR 1=1"]);
});

test("StarRocks-specific numeric failures remain separate from MySQL codes", () => {
  for (const [errno, reason] of [
    [5203, "permission"],
    [5204, "permission"],
    [5205, "tls"],
    [5024, "timeout"],
    [5501, "source_changed"],
    [5502, "source_changed"],
    [5509, "source_changed"],
  ] as const) {
    assert.equal(
      classifyFailure("starrocks", { errno, message: "private" }).reason,
      reason,
    );
    assert.equal(classifyFailure("mysql", { errno }).reason, "unknown");
  }
  assert.equal(
    classifyFailure("starrocks", { errno: 9999, message: "permission timeout" })
      .reason,
    "unknown",
  );
});
