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
