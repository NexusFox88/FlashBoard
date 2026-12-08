import { test } from "node:test";
import assert from "node:assert/strict";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import type { DataExecutor } from "../apps/server/src/data/executor.js";

test("registered adapters route validation and execution by connection and reject ambiguous schemes", async () => {
  const seen: string[] = [];
  const adapter = (name: string): DataExecutor => ({
    validateConnection() {
      seen.push(name + ":connection");
    },
    validateQuery() {
      seen.push(name + ":query");
    },
    async test() {},
    async catalog() {
      return { tables: [] };
    },
    async execute(_credential, _query, _dataset, filters) {
      seen.push(name + ":execute");
      assert.equal(filters[0].value, "tenant-a");
      return { columns: [], rows: [], rowCount: 0, truncated: false };
    },
  });
  const registered = [
    { id: "warehouse_a", schemes: ["warehouse-a"], executor: adapter("a") },
    { id: "warehouse_b", schemes: ["warehouse-b"], executor: adapter("b") },
  ];
  const router = new RoutingExecutor(
    (ds) => `${ds.connectionId}://private`,
    registered,
  );
  const ds = {
    id: "dataset",
    name: "D",
    schema: "main",
    table: "events",
    columns: ["tenant"],
    connectionId: "warehouse-b",
  };
  router.validateConnection("warehouse-a://private");
  router.validateQuery({ datasetId: ds.id }, ds);
  await router.execute("warehouse-b://private", { datasetId: ds.id }, ds, [
    { field: "tenant", op: "eq", value: "tenant-a" },
  ]);
  assert.deepEqual(seen, ["a:connection", "b:query", "b:execute"]);
  assert.throws(
    () =>
      new RoutingExecutor(
        () => "",
        [
          ...registered,
          { id: "duplicate", schemes: ["postgres"], executor: adapter("c") },
        ],
      ),
    /unique/,
  );
  assert.throws(
    () => router.validateConnection("unknown://private"),
    (error: unknown) =>
      !String(error).includes("private") &&
      String(error).includes("No connector"),
  );
});
