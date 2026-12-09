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
