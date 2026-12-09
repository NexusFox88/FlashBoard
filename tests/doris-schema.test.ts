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
