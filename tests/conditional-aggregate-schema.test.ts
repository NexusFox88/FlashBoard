import { test } from "node:test";
import assert from "node:assert/strict";
import { querySchema } from "@flash_board/schema";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
test("conditional metrics are bounded and persisted condition fields remain dataset dependencies", () => {
  const query = {
    datasetId: "d",
    metrics: [
      {
        op: "count" as const,
        as: "n",
        filters: [{ field: "status", op: "eq" as const, value: "paid" }],
      },
    ],
  };
  assert.equal(
    querySchema.safeParse({
      ...query,
      metrics: [
        {
          ...query.metrics[0],
          filters: Array(11).fill(query.metrics[0].filters[0]),
        },
      ],
    }).success,
    false,
  );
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
        charts: [{ id: "x", title: "X", type: "metric", query }],
      },
    ],
  };
  assert.equal(parseMetadata(state).dashboards.length, 1);
  state.datasets[0].columns = ["amount"];
  assert.throws(() => parseMetadata(state));
});
test("conditional metrics and nested filter operators are rejected before unsupported custom drivers run", async () => {
  const query = querySchema.parse({
    datasetId: "d",
    metrics: [
      {
        op: "count",
        as: "n",
        filters: [{ field: "status", op: "eq", value: "paid" }],
      },
    ],
  });
  const ds = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "s",
    table: "t",
    columns: ["status"],
  };
  for (const conditionalAggregates of [undefined, true]) {
    const executor = new RoutingExecutor(
      () => "limited://source",
      [
        {
          id: "limited",
          schemes: ["limited"],
          capabilities: {
            aggregates: ["count"],
            timeGrains: [],
            filterOperators: conditionalAggregates ? [] : ["eq"],
            maxRows: 1000,
            conditionalAggregates,
          },
          executor: {
            validateConnection() {},
            validateQuery() {
              assert.fail("driver must not run");
            },
            async test() {},
            async catalog() {
              return { tables: [] };
            },
            async execute() {
              assert.fail("driver must not run");
            },
          },
        },
      ],
    );
    assert.throws(
      () => executor.validateQuery(query, ds),
      /declared capabilities/,
    );
    await assert.rejects(
      async () => executor.execute("limited://source", query, ds, []),
      /declared capabilities/,
    );
  }
});
