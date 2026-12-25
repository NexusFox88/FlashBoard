import test from "node:test";
import assert from "node:assert/strict";
import { querySchema, queryOutputFields } from "@flash_board/schema";
import { compileQuery } from "../apps/server/src/data/structured-query.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";

const dataset = {
  id: "d",
  name: "D",
  connectionId: "c",
  schema: "s",
  table: "t",
  columns: ["amount"],
};
const base = {
  datasetId: "d",
  metrics: [{ op: "sum" as const, field: "amount", as: "total" }],
};
const calculation = {
  as: "derived",
  op: "divide" as const,
  left: { metric: "total" },
  right: { value: 2 },
};

test("calculation inputs reject forward/cyclic/raw references and unbounded constants before execution", () => {
  for (const invalid of [
    { ...calculation, left: { metric: "amount" } },
    { ...calculation, left: { metric: "derived" } },
    { ...calculation, as: "total" },
    { ...calculation, right: { value: Infinity } },
    { ...calculation, right: { value: 1e13 } },
    { ...calculation, right: { value: "2; DELETE FROM t" } },
    { ...calculation, left: { metric: "total", value: 1 } },
    { ...calculation, op: "eval" },
  ])
    assert.equal(
      querySchema.safeParse({ ...base, calculations: [invalid] }).success,
      false,
    );
  assert.equal(
    querySchema.safeParse({
      datasetId: "d",
      calculations: [{ ...calculation, left: { value: 2 } }],
    }).success,
    false,
  );
  assert.equal(
    querySchema.safeParse({
      ...base,
      calculations: Array.from({ length: 41 }, (_, i) => ({
        ...calculation,
        as: `c${i}`,
      })),
    }).success,
    false,
  );
  assert.equal(
    querySchema.safeParse({
      datasetId: "d",
      semantic: { viewId: "v", metrics: ["m"] },
      calculations: [],
    }).success,
    false,
  );
});

test("calculated outputs are composed before filtering/order/page with existing dialect quoting and binding", () => {
  const query = querySchema.parse({
    ...base,
    calculations: [
      calculation,
      {
        as: 'profit"quoted',
        op: "subtract",
        left: { metric: "total" },
        right: { metric: "derived" },
      },
    ],
    aggregateFilters: [{ field: 'profit"quoted', op: "gt", value: 9 }],
    orderBy: [{ field: 'profit"quoted', direction: "desc" }],
    limit: 1,
  });
  assert.deepEqual(queryOutputFields(query, dataset.columns), [
    "total",
    "derived",
    'profit"quoted',
  ]);
  for (const dialect of [
    "postgres",
    "mysql",
    "duckdb",
    "sqlite",
    "clickhouse",
    "trino",
    "mssql",
  ] as const) {
    const compiled = compileQuery(query, dataset, [], dialect);
    assert.match(compiled.text, /NULLIF/);
    assert.match(compiled.text, /flashboard_calculation_1/);
    assert.ok(compiled.values.includes(9));
    assert.equal(compiled.limit, 1);
  }
});

test("a custom adapter's ratio support does not silently opt into calculated metrics", async () => {
  const executor = new RoutingExecutor(
    () => "limited://source",
    [
      {
        id: "limited",
        schemes: ["limited"],
        capabilities: {
          aggregates: ["sum"],
          timeGrains: [],
          filterOperators: [],
          maxRows: 1000,
          ratioMetrics: true,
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
  const query = querySchema.parse({ ...base, calculations: [calculation] });
  assert.throws(
    () => executor.validateQuery(query, dataset),
    /declared capabilities/,
  );
  await assert.rejects(
    async () => executor.execute("limited://source", query, dataset, []),
    /declared capabilities/,
  );
});
