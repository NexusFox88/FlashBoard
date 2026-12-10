import { test } from "node:test";
import assert from "node:assert/strict";
import {
  querySchema,
  filterExpressionSchema,
  expressionFilters,
  describeInputSchema,
  type FilterExpression,
} from "@flash_board/schema";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
const leaf = { field: "amount", op: "gt" as const, value: 0 };
test("expression schema bounds depth/width/leaves and aggregate alias references", () => {
  let nested: FilterExpression = leaf;
  for (let i = 0; i < 4; i++) nested = { all: [nested] };
  assert.ok(filterExpressionSchema.safeParse(nested).success);
  for (const bad of [
    { all: [nested] },
    { any: [] },
    { all: Array(11).fill(leaf) },
    { ...leaf, any: [leaf] },
    "amount > 0",
  ])
    assert.equal(filterExpressionSchema.safeParse(bad).success, false);
  const hundred = { all: Array(10).fill({ any: Array(10).fill(leaf) }) };
  assert.ok(querySchema.safeParse({ datasetId: "d", where: hundred }).success);
  assert.equal(
    querySchema.safeParse({
      datasetId: "d",
      where: hundred,
      metrics: [{ op: "count", as: "n", where: leaf }],
    }).success,
    false,
  );
  assert.equal(
    querySchema.safeParse({
      datasetId: "d",
      metrics: [{ op: "count", as: "n" }],
      aggregateWhere: leaf,
    }).success,
    false,
  );
  assert.deepEqual(expressionFilters({ any: [leaf, { all: [leaf] }] }), [
    leaf,
    leaf,
  ]);
  assert.ok(
    JSON.stringify(describeInputSchema("query")).includes('"aggregateWhere"'),
  );
  assert.ok(
    JSON.stringify(describeInputSchema("query")).length < 20000,
    "agent schema uses shared definitions rather than exponential inline expansion",
  );
});
test("expression fields remain persisted source dependencies in row and metric scopes", () => {
  const state = {
    connections: [
      { id: "c", name: "C", secret: Buffer.alloc(32).toString("base64") },
    ],
    datasets: [
      {
        id: "d",
        name: "D",
        connectionId: "c",
        schema: "s",
        table: "t",
        columns: ["amount", "status"],
      },
    ],
    dashboards: [
      {
        id: "dash",
        title: "D",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        charts: [
          {
            id: "c",
            title: "C",
            type: "metric",
            query: {
              datasetId: "d",
              where: { any: [{ field: "status", op: "eq", value: "paid" }] },
              metrics: [{ op: "count", as: "n", where: { all: [leaf] } }],
            },
          },
        ],
      },
    ],
  };
  assert.equal(parseMetadata(state).dashboards.length, 1);
  for (const columns of [["amount"], ["status"]])
    assert.throws(() =>
      parseMetadata({
        ...state,
        datasets: [{ ...state.datasets[0], columns }],
      }),
    );
});
test("custom adapters must opt into expressions and all nested filter operations", () => {
  const credential = "custom://fixture";
  const builtins = new RoutingExecutor(() => credential).list();
  assert.ok(builtins.every((c) => c.capabilities?.filterExpressions));
  const capabilities = { ...builtins[0].capabilities! };
  let called = false;
  const executor = {
    validateConnection() {},
    validateQuery() {
      called = true;
    },
    async test() {},
    async catalog() {
      return { tables: [] };
    },
    async execute() {
      called = true;
      return { columns: [], rows: [], rowCount: 0, truncated: false };
    },
  };
  const dataset = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "s",
    table: "t",
    columns: ["amount"],
  };
  for (const overrides of [
    { filterExpressions: false },
    { filterOperators: ["eq"] as const },
  ]) {
    const router = new RoutingExecutor(
      () => credential,
      [
        {
          id: "custom",
          schemes: ["custom"],
          executor,
          capabilities: {
            ...capabilities,
            ...overrides,
            filterOperators: [
              ...(overrides.filterOperators ?? capabilities.filterOperators),
            ],
          },
        },
      ],
    );
    assert.throws(
      () =>
        router.validateQuery(
          { datasetId: "d", where: { all: [{ any: [leaf] }] } },
          dataset,
        ),
      /declared capabilities/,
    );
    assert.equal(called, false);
  }
});
