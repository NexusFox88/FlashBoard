import { test } from "node:test";
import assert from "node:assert/strict";
import { querySchema, queryOutputFields } from "@flash_board/schema";
import { compileQuery } from "../apps/server/src/data/structured-query.js";
test("ratio definitions require base aggregates and reject arbitrary expressions, cycles and invalid scales", () => {
  const base = { datasetId: "d", metrics: [{ op: "count" as const, as: "n" }] };
  for (const ratio of [
    { numerator: "n", denominator: "unknown", as: "r" },
    { numerator: "r", denominator: "n", as: "r" },
    { numerator: "n", denominator: "n", as: "r", scale: Infinity },
    { numerator: "n", denominator: "n", as: "r", scale: "100" },
    { numerator: "n", denominator: "n", as: "r", scale: -1 },
    { numerator: "n", denominator: "n", as: "r", scale: 1000001 },
    { numerator: "n", denominator: "n", as: "r", sql: "SELECT 1" },
  ])
    assert.equal(
      querySchema.safeParse({ ...base, ratios: [ratio] }).success,
      false,
    );
  const query = querySchema.parse({
    ...base,
    ratios: [
      { numerator: "n", denominator: "n", as: 'ratio" quoted', scale: 0.1 },
    ],
    aggregateFilters: [{ field: 'ratio" quoted', op: "gt", value: 0.05 }],
  });
  assert.deepEqual(queryOutputFields(query, ["secret"]), [
    "n",
    'ratio" quoted',
  ]);
  for (const dialect of [
    "postgres",
    "mysql",
    "duckdb",
    "sqlite",
    "clickhouse",
    "trino",
  ] as const) {
    const compiled = compileQuery(
      query,
      {
        id: "d",
        name: "D",
        connectionId: "c",
        schema: "s",
        table: "t",
        columns: ["secret"],
      },
      [],
      dialect,
    );
    assert.ok(compiled.text.includes("NULLIF"));
    assert.ok(compiled.values.includes(0.05));
  }
});

test("declared custom adapters must opt into ratios before query validation or execution", async () => {
  const { RoutingExecutor } = await import(
    "../apps/server/src/data/registry.js"
  );
  const ds = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "s",
    table: "t",
    columns: ["x"],
  };
  const executor = new RoutingExecutor(
    () => "limited://source",
    [
      {
        id: "limited",
        schemes: ["limited"],
        capabilities: {
          aggregates: ["count"],
          timeGrains: [],
          filterOperators: [],
          maxRows: 1000,
        },
        executor: {
          validateConnection() {},
          validateQuery() {
            assert.fail("must reject before driver validation");
          },
          async test() {},
          async catalog() {
            return { tables: [] };
          },
          async execute() {
            assert.fail("must reject before driver execution");
          },
        },
      },
    ],
  );
  const query = querySchema.parse({
    datasetId: "d",
    metrics: [{ op: "count", as: "n" }],
    ratios: [{ numerator: "n", denominator: "n", as: "r" }],
  });
  assert.throws(
    () => executor.validateQuery(query, ds),
    /declared capabilities/,
  );
  await assert.rejects(
    async () => executor.execute("limited://source", query, ds, []),
    /declared capabilities/,
  );
});
