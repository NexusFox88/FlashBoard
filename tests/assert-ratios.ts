import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";
import type { Query } from "@flash_board/schema";
export async function assertRatios(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const query: Query = {
    datasetId,
    metrics: [
      { op: "sum", field: "amount", as: "amount" },
      { op: "count", as: "rows" },
      { op: "count", field: "occurred_at", as: "dated" },
    ],
    ratios: [
      { numerator: "amount", denominator: "rows", as: "per_row" },
      { numerator: "dated", denominator: "rows", as: "coverage", scale: 100 },
      { numerator: "rows", denominator: "dated", as: "inverse" },
    ],
  };
  const policy = { field: tenant, op: "eq" as const, value: "alpha" };
  const baseline = await client.query({ ...query, filters: [policy] });
  const expected =
    Number(baseline.rows[0].amount) / Number(baseline.rows[0].rows);
  assert.ok(Math.abs(Number(baseline.rows[0].per_row) - expected) < 1e-8);
  assert.ok(
    Math.abs(
      Number(baseline.rows[0].coverage) -
        (100 * Number(baseline.rows[0].dated)) / Number(baseline.rows[0].rows),
    ) < 1e-8,
  );
  const d = await client.createDashboard({
    title: "Scoped ratios",
    filters: [{ field: "amount", type: "number", label: "Amount", op: "gte" }],
    charts: [
      {
        id: "ratio",
        title: "Average amount",
        type: "metric",
        y: "per_row",
        query,
      },
    ],
  });
  const session = await client.createEmbed(d.id, {
    allowedOrigins: ["http://localhost:4173"],
    rowFilters: [policy],
  });
  const viewer = createClient({
    baseUrl,
    token: session.token,
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Origin", "http://localhost:4173");
      return fetch(url, { ...init, headers });
    },
  });
  assert.deepEqual(
    (await viewer.queryChart(d.id, "ratio")).rows,
    baseline.rows,
  );
  assert.notEqual(
    Number((await client.queryChart(d.id, "ratio")).rows[0].per_row),
    expected,
  );
  const filter = { field: "amount", op: "gte" as const, value: 20 };
  assert.deepEqual(
    (await viewer.queryChart(d.id, "ratio", [filter])).rows,
    (await client.query({ ...query, filters: [policy, filter] })).rows,
  );
  assert.ok(
    (await viewer.exportChart(d.id, "ratio")).columns.includes("per_row"),
  );
  const zero = await client.query({
    ...query,
    filters: [policy, { field: "occurred_at", op: "eq", value: null }],
  });
  assert.equal(zero.rows[0].inverse, null);
  assert.equal(Number(zero.rows[0].coverage), 0);
  const empty = await client.query({
    ...query,
    filters: [{ field: tenant, op: "eq", value: "none" }],
  });
  for (const key of ["per_row", "coverage", "inverse"])
    assert.equal(empty.rows[0][key], null);
  const groups = await client.query({
    ...query,
    dimensions: [tenant],
    aggregateFilters: [{ field: "per_row", op: "lt", value: 50000 }],
    orderBy: [{ field: "per_row", direction: "desc", nulls: "last" }],
    limit: 1,
  });
  assert.equal(groups.rows[0][tenant], "alpha");
  const time = await client.query({
    ...query,
    filters: [policy],
    timeDimensions: [{ field: "occurred_at", grain: "month", as: "month" }],
    orderBy: [{ field: "month", direction: "asc", nulls: "last" }],
  });
  assert.ok(time.rowCount >= 2);
  for (const row of time.rows)
    assert.ok(
      Math.abs(Number(row.per_row) - Number(row.amount) / Number(row.rows)) <
        1e-8,
    );
  await assert.rejects(
    client.query({
      ...query,
      ratios: [{ numerator: "amount", denominator: "rows", as: "amount" }],
    }),
    (e) => e instanceof ApiError && e.status === 400,
  );
  await client.deleteDashboard(d.id);
}
