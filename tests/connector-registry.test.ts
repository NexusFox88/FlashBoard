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

test("capability declarations are immutable snapshots and enforced before adapter execution", async () => {
  let calls = 0;
  const executor: DataExecutor = {
    validateConnection() {},
    validateQuery() {
      calls++;
    },
    async test() {},
    async catalog() {
      return { tables: [] };
    },
    async execute() {
      calls++;
      return { columns: [], rows: [], rowCount: 0, truncated: false };
    },
  };
  const capabilities = {
    aggregates: ["count" as const],
    timeGrains: [],
    filterOperators: ["eq" as const],
    maxRows: 50,
  };
  const router = new RoutingExecutor(
    () => "limited://secret",
    [{ id: "limited", schemes: ["limited"], executor, capabilities }],
  );
  capabilities.maxRows = 1000;
  const copy = router.describe("limited://secret");
  copy.capabilities!.maxRows = 1000;
  assert.equal(router.describe("limited://secret").capabilities!.maxRows, 50);
  const ds = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "s",
    table: "t",
    columns: ["amount", "tenant", "date"],
  };
  for (const query of [
    { datasetId: ds.id },
    { datasetId: ds.id, limit: 51 },
    {
      datasetId: ds.id,
      limit: 50,
      filters: [{ field: "tenant", op: "not_in" as const, value: ["a"] }],
    },
    {
      datasetId: ds.id,
      limit: 50,
      metrics: [{ op: "count" as const, as: "n" }],
      aggregateFilters: [{ field: "n", op: "eq" as const, value: 1 }],
    },
    {
      datasetId: ds.id,
      limit: 50,
      orderBy: [
        { field: "amount", direction: "asc" as const, nulls: "last" as const },
      ],
    },
    {
      datasetId: ds.id,
      limit: 50,
      metrics: [{ field: "amount", op: "sum" as const, as: "total" }],
    },
    {
      datasetId: ds.id,
      limit: 50,
      timeDimensions: [
        { field: "date", grain: "month" as const, as: "period" },
      ],
    },
  ])
    assert.throws(
      () => router.validateQuery(query, ds),
      /declared capabilities/,
    );
  assert.throws(
    () =>
      router.execute("limited://secret", { datasetId: ds.id, limit: 50 }, ds, [
        { field: "tenant", op: "in", value: ["a"] },
      ]),
    /declared capabilities/,
  );
  assert.equal(calls, 0);
  await router.execute(
    "limited://secret",
    { datasetId: ds.id, limit: 50 },
    ds,
    [{ field: "tenant", op: "eq", value: "a" }],
  );
  assert.equal(calls, 1);
  const legacy = new RoutingExecutor(
    () => "legacy://secret",
    [{ id: "legacy", schemes: ["legacy"], executor }],
  );
  assert.equal(legacy.describe("legacy://secret").capabilities, null);
});

test("period comparison requires explicit capability before touching a source", () => {
  let called = false;
  const executor: DataExecutor = {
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
    columns: ["occurred"],
  };
  const query = {
    datasetId: "d",
    metrics: [{ op: "count" as const, as: "n" }],
    comparison: {
      range: {
        field: "occurred",
        type: "timestamp" as const,
        range: { kind: "relative" as const, unit: "month" as const, count: 1 },
      },
      baseline: "previous_period" as const,
    },
  };
  for (const capabilities of [
    undefined,
    {
      aggregates: ["count" as const],
      timeGrains: [],
      filterOperators: [],
      maxRows: 1000,
      dateRanges: true,
      conditionalAggregates: true,
      ratioMetrics: true,
      calculatedMetrics: true,
    },
  ]) {
    const router = new RoutingExecutor(
      () => "limited://private",
      [{ id: "limited", schemes: ["limited"], executor, capabilities }],
    );
    assert.throws(
      () => router.validateQuery(query, dataset),
      (e: unknown) => e instanceof Error && /has not declared/.test(e.message),
    );
  }
  const scalarOnly = new RoutingExecutor(
    () => "limited://private",
    [
      {
        id: "limited",
        schemes: ["limited"],
        executor,
        capabilities: {
          aggregates: ["count"],
          timeGrains: ["day"],
          filterOperators: [],
          maxRows: 1000,
          dateRanges: true,
          periodComparisons: true,
          conditionalAggregates: true,
          ratioMetrics: true,
          calculatedMetrics: true,
        },
      },
    ],
  );
  assert.throws(
    () =>
      scalarOnly.validateQuery(
        {
          ...query,
          comparison: { ...query.comparison, timeAlignment: "position" },
          timeDimensions: [{ field: "occurred", grain: "day", as: "period" }],
        },
        dataset,
      ),
    /has not declared time-series comparison/,
  );
  assert.throws(
    () =>
      scalarOnly.validateQuery(
        {
          ...query,
          comparison: undefined,
          timeRange: query.comparison.range,
          timeSeries: { fill: "calendar" },
          timeDimensions: [{ field: "occurred", grain: "day", as: "day" }],
        },
        dataset,
      ),
    /has not declared calendar fill/,
  );
  const calendarOnly = new RoutingExecutor(
    () => "limited://private",
    [
      {
        id: "limited",
        schemes: ["limited"],
        executor,
        capabilities: {
          aggregates: ["count"],
          timeGrains: ["day"],
          filterOperators: [],
          maxRows: 1000,
          dateRanges: true,
          calendarFill: true,
        },
      },
    ],
  );
  assert.throws(
    () =>
      calendarOnly.validateQuery(
        {
          ...query,
          comparison: undefined,
          timeRange: query.comparison.range,
          timeSeries: { fill: "calendar" },
          timeDimensions: [{ field: "occurred", grain: "day", as: "day" }],
          windowMetrics: [{ op: "running_sum", field: "n", as: "cumulative" }],
        },
        dataset,
      ),
    /has not declared window metric/,
  );
  assert.equal(called, false);
});
