import assert from "node:assert/strict";
import { test } from "node:test";
import { executeConnector } from "./client.mjs";
import { requestConnector } from "./transport.mjs";
const python = process.env.CONNECTOR_PYTHON;
const credential = process.env.TEST_DATABASE_URL;
if (!python || !credential)
  throw new Error("Set CONNECTOR_PYTHON and dedicated TEST_DATABASE_URL");
const dataset = {
  id: "sales",
  name: "Fixture",
  connectionId: "fixture",
  schema: "public",
  table: "sales",
  columns: ["tenant_id", "country", "revenue"],
};
const query = {
  datasetId: "sales",
  metrics: [{ op: "sum", field: "revenue", as: "total" }],
};
const authorizationFilters = [{ field: "tenant_id", op: "eq", value: "alpha" }];
const input = { dataset, query, authorizationFilters };
test("real worker calculated metrics keep policy, dependency order, filtering and zero semantics", async () => {
  const calculated = {
    ...query,
    metrics: [...query.metrics, { op: "count", as: "orders" }],
    calculations: [
      {
        as: "adjusted",
        op: "subtract",
        left: { metric: "total" },
        right: { value: 400 },
      },
      {
        as: "per_order",
        op: "divide",
        left: { metric: "adjusted" },
        right: { metric: "orders" },
      },
      {
        as: "undefined",
        op: "divide",
        left: { metric: "total" },
        right: { value: 0 },
      },
    ],
  };
  const result = await executeConnector(python, credential, {
    ...input,
    query: calculated,
  });
  assert.equal(Number(result.rows[0].adjusted), 5000);
  assert.equal(Number(result.rows[0].per_order), 1250);
  assert.equal(result.rows[0].undefined, null);
  const us = await executeConnector(python, credential, {
    ...input,
    query: {
      ...calculated,
      filters: [{ field: "country", op: "eq", value: "US" }],
      aggregateFilters: [{ field: "per_order", op: "gt", value: 1299 }],
    },
  });
  assert.equal(Number(us.rows[0].per_order), 1300);
});

test("Node to real upstream PostgreSQL retains policy and decimal", async () => {
  const result = await executeConnector(python, credential, input);
  assert.deepEqual(result, {
    columns: ["total"],
    rows: [{ total: "5400.00" }],
    truncated: false,
    rowCount: 1,
  });
  const filtered = await executeConnector(python, credential, {
    ...input,
    query: {
      ...query,
      where: {
        any: [
          { field: "tenant_id", op: "eq", value: "beta" },
          { field: "country", op: "eq", value: "CN" },
        ],
      },
    },
  });
  assert.equal(filtered.rows[0].total, "2400.00");
});
test("invalid queries fail before spawning", async () => {
  for (const bad of [
    { ...input, query: { ...query, datasetId: "other" } },
    { ...input, query: { ...query, metrics: [{ op: "sum", as: "total" }] } },
    { ...input, query: { ...query, offset: 1 } },
    { ...input, query: { ...query, sql: "SELECT secret" } },
    { ...input, authorizationFilters: undefined },
  ])
    await assert.rejects(executeConnector("/must-not-spawn", credential, bad), {
      code: "INVALID_REQUEST",
    });
});
test("direct worker input schema rejects arbitrary query fields", async () => {
  await assert.rejects(
    requestConnector(python, {
      version: 1,
      operation: "execute",
      credential,
      ...input,
      query: { ...query, sql: "SELECT secret" },
    }),
    { code: "INVALID_REQUEST" },
  );
});

test("real PostgreSQL six UTC grains preserve offset timestamps, NULL and tenant policy", async () => {
  const expected = {
    hour: ["2026-02-01T01", "2026-02-01T05", "2026-02-02T00", "2026-03-01T00"],
    day: ["2026-02-01T00", "2026-02-02T00", "2026-03-01T00"],
    week: ["2026-01-26T00", "2026-02-02T00", "2026-02-23T00"],
    month: ["2026-02-01T00", "2026-03-01T00"],
    quarter: ["2026-01-01T00"],
    year: ["2026-01-01T00"],
  };
  for (const [grain, buckets] of Object.entries(expected)) {
    const result = await executeConnector(python, credential, {
      dataset: {
        ...dataset,
        id: "times",
        table: "time_events",
        columns: ["occurred_at", "amount", "tenant_id"],
      },
      query: {
        datasetId: "times",
        timeDimensions: [{ field: "occurred_at", grain, as: "bucket" }],
        metrics: [{ field: "amount", op: "sum", as: "total" }],
        orderBy: [{ field: "bucket", direction: "asc", nulls: "last" }],
      },
      authorizationFilters,
    });
    assert.deepEqual(
      result.rows.slice(0, -1).map((row) => row.bucket.slice(0, 13)),
      buckets,
      grain,
    );
    assert.equal(result.rows.at(-1).bucket, null);
    assert.equal(result.rows.at(-1).total, "5.00");
    assert.equal(
      result.rows.reduce((sum, row) => sum + Number(row.total), 0),
      105,
    );
  }
});

test("unverified literal-search backends reject before spawning", async () => {
  const { UpstreamExecutor } = await import("../server/dist/index.js");
  const executor = new UpstreamExecutor("/must-not-spawn");
  await assert.rejects(
    executor.execute(
      "mysql://fixture@localhost/db",
      {
        ...query,
        filters: [{ field: "country", op: "contains", value: "%" }],
      },
      dataset,
      authorizationFilters,
    ),
    (error) => error.code === "UNSUPPORTED_QUERY",
  );
});

test("actual worker deadlines retain a safe API failure reason", async () => {
  const { UpstreamExecutor } = await import("../server/dist/index.js");
  const { failureDetails } = await import("../server/dist/data/failure.js");
  const executor = new UpstreamExecutor(python, ["public"], 1);
  for (const operation of [
    () => executor.test(credential),
    () => executor.catalog(credential),
    () => executor.execute(credential, query, dataset, authorizationFilters),
  ]) {
    await assert.rejects(operation(), (error) => {
      assert.deepEqual(failureDetails(error), {
        reason: "timeout",
        retryable: false,
      });
      assert.equal(error.message, "Database operation failed");
      assert.ok(!JSON.stringify(error).includes(credential));
      return true;
    });
  }
});

test("real oversized query result retains the resource-limit reason", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { UpstreamExecutor } = await import("../server/dist/index.js");
  const { failureDetails } = await import("../server/dist/data/failure.js");
  const directory = await mkdtemp(join(tmpdir(), "flashboard-limit-"));
  try {
    const path = join(directory, "fixture.db");
    execFileSync(
      python,
      [
        "-c",
        "import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); db.execute('CREATE TABLE payload (value TEXT)'); db.execute('INSERT INTO payload VALUES (?)', ('x'*(17*1024*1024),)); db.commit(); db.close()",
        path,
      ],
      { stdio: "ignore" },
    );
    const executor = new UpstreamExecutor(python, ["main"]);
    await assert.rejects(
      executor.execute(
        `sqlite:///${path}`,
        { datasetId: "large", limit: 1 },
        {
          ...dataset,
          id: "large",
          schema: "main",
          table: "payload",
          columns: ["value"],
        },
        [],
      ),
      (error) => {
        assert.deepEqual(failureDetails(error), {
          reason: "resource_limit",
          retryable: false,
        });
        assert.equal(error.message, "Database operation failed");
        return true;
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("comparison transport derives both windows instead of accepting supplied private bounds", async () => {
  const source = {
    id: "comparison",
    name: "Comparison",
    connectionId: "fixture",
    schema: "public",
    table: "comparison_sales",
    columns: ["occurred_at", "amount", "tenant"],
  };
  const broad = { start: "2020-01-01T00:00:00Z", end: "2030-01-01T00:00:00Z" };
  const result = await executeConnector(python, credential, {
    dataset: source,
    query: {
      datasetId: source.id,
      metrics: [{ op: "sum", field: "amount", as: "total" }],
      comparison: {
        range: {
          field: "occurred_at",
          type: "timestamp",
          range: { kind: "absolute", start: "2026-03-01", end: "2026-04-01" },
        },
        baseline: { kind: "absolute", start: "2026-02-01", end: "2026-03-01" },
      },
    },
    comparisonBounds: { current: broad, previous: broad },
    authorizationFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
  });
  assert.deepEqual(result.columns, [
    "total",
    "total__previous",
    "total__change",
    "total__change_rate",
  ]);
  assert.equal(Number(result.rows[0].total), 230);
  assert.equal(Number(result.rows[0].total__previous), 150);
  assert.equal(Number(result.rows[0].total__change), 80);
});

test("time-series transport replaces supplied bucket mapping with calendar-derived intervals", async () => {
  const dataset = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "public",
    table: "comparison_sales",
    columns: ["occurred_at", "amount", "tenant"],
  };
  const broad = { start: "2020-01-01T00:00:00Z", end: "2030-01-01T00:00:00Z" };
  const result = await executeConnector(python, credential, {
    dataset,
    query: {
      datasetId: "d",
      metrics: [{ op: "sum", field: "amount", as: "total" }],
      timeDimensions: [{ field: "occurred_at", grain: "day", as: "period" }],
      comparison: {
        timeAlignment: "position",
        range: {
          field: "occurred_at",
          type: "timestamp",
          range: { kind: "absolute", start: "2026-03-01", end: "2026-04-01" },
        },
        baseline: { kind: "absolute", start: "2026-02-01", end: "2026-03-01" },
      },
      orderBy: [{ field: "period", direction: "asc" }],
    },
    comparisonBounds: {
      current: broad,
      previous: broad,
      series: [
        {
          current: { ...broad, key: broad.start },
          previous: { ...broad, key: broad.start },
        },
      ],
    },
    authorizationFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
  });
  assert.deepEqual(
    result.rows.map((row) => [
      row.period,
      row.period__previous,
      Number(row.total),
      row.total__previous === null ? null : Number(row.total__previous),
    ]),
    [
      ["2026-03-10T00:00:00Z", "2026-02-10T00:00:00Z", 150, 150],
      ["2026-03-11T00:00:00Z", "2026-02-11T00:00:00Z", 80, null],
    ],
  );
});

test("calendar fill rebuilds the private date grid and preserves source absence semantics", async () => {
  const broad = {
    key: "2020-01-01T00:00:00Z",
    start: "2020-01-01T00:00:00Z",
    end: "2030-01-01T00:00:00Z",
  };
  const result = await executeConnector(python, credential, {
    dataset: {
      id: "d",
      name: "D",
      connectionId: "c",
      schema: "public",
      table: "calendar_sales",
      columns: ["occurred_at", "amount", "tenant"],
    },
    query: {
      datasetId: "d",
      timeSeries: { fill: "calendar" },
      windowMetrics: [
        { op: "running_sum", field: "total", as: "cumulative" },
        { op: "moving_average", field: "total", as: "average", periods: 2 },
      ],
      timeRange: {
        field: "occurred_at",
        type: "timestamp",
        range: { kind: "absolute", start: "2026-03-01", end: "2026-03-06" },
      },
      timeDimensions: [{ field: "occurred_at", grain: "day", as: "day" }],
      metrics: [{ op: "sum", field: "amount", as: "total" }],
      orderBy: [{ field: "day", direction: "asc" }],
    },
    calendarBuckets: [{ current: broad, previous: null }],
    authorizationFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
  });
  assert.equal(result.rows.length, 5);
  assert.deepEqual(
    result.rows.map((r) => Number(r.cumulative)),
    [10, 17, 17, 17, 17],
  );
  assert.deepEqual(
    result.rows.map((r) => (r.average === null ? null : Number(r.average))),
    [10, 8.5, 3.5, 0, null],
  );
  assert.equal(result.rows[0].day, "2026-03-01T00:00:00Z");
  assert.deepEqual(
    result.rows.map((row) => [
      row.total === null ? null : Number(row.total),
      row.day__missing,
    ]),
    [
      [10, false],
      [7, false],
      [0, false],
      [null, false],
      [null, true],
    ],
  );
});
