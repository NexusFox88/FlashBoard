import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";
import type { Query } from "@flash_board/schema";
export async function assertExpressions(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const raw = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "eq", value: "alpha" }],
  });
  const eligible = raw.rows.filter(
    (r) => r.occurred_at != null && Number(r.amount) >= 20,
  );
  assert.ok(eligible.length);
  const amounts = eligible.map((r) => Number(r.amount));
  const cutoff = (Math.min(...amounts) + Math.max(...amounts)) / 2;
  const expectedTotal = amounts.reduce((a, b) => a + b, 0);
  const expectedSelected = amounts
    .filter((n) => n <= cutoff)
    .reduce((a, b) => a + b, 0);
  const query: Query = {
    datasetId,
    filters: [{ field: "amount", op: "gte", value: 0 }],
    where: {
      any: [
        { field: tenant, op: "eq", value: "beta" },
        {
          all: [
            { field: "amount", op: "gte", value: 20 },
            { field: "occurred_at", op: "not_in", value: [null] },
            { field: "amount", op: "not_in", value: [] },
          ],
        },
        { field: tenant, op: "eq", value: "alpha' OR 1=1 --" },
      ],
    },
    metrics: [
      { op: "count", as: "rows" },
      { op: "sum", field: "amount", as: "total" },
      {
        op: "sum",
        field: "amount",
        as: "selected",
        filters: [{ field: "amount", op: "gte", value: 0 }],
        where: {
          any: [
            { field: "amount", op: "lte", value: cutoff },
            { field: tenant, op: "eq", value: "beta" },
          ],
        },
      },
      {
        op: "count",
        as: "other_tenant",
        where: { field: tenant, op: "eq", value: "beta" },
      },
    ],
    ratios: [
      { numerator: "selected", denominator: "total", as: "share", scale: 100 },
    ],
    aggregateWhere: {
      any: [
        {
          all: [
            { field: "rows", op: "gt", value: 0 },
            { field: "total", op: "gt", value: 0 },
          ],
        },
        { field: "other_tenant", op: "gt", value: 0 },
      ],
    },
  };
  const dashboard = await client.createDashboard({
    title: "Boolean scopes",
    filters: [{ field: "amount", label: "Minimum", type: "number", op: "gte" }],
    charts: [
      { id: "summary", title: "Summary", type: "table", query },
      {
        id: "months",
        title: "Months",
        type: "table",
        query: {
          ...query,
          timeDimensions: [
            { field: "occurred_at", grain: "month", as: "period" },
          ],
          orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
          limit: 1,
        },
      },
    ],
  });
  const session = await client.createEmbed(dashboard.id, {
    allowedOrigins: ["http://localhost:4173"],
    rowFilters: [{ field: tenant, op: "eq", value: "alpha" }],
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
  const result = (await viewer.queryChart(dashboard.id, "summary")).rows[0];
  assert.equal(Number(result.rows), eligible.length);
  assert.equal(Number(result.total), expectedTotal);
  assert.equal(Number(result.selected), expectedSelected);
  assert.equal(Number(result.other_tenant), 0);
  assert.ok(
    Math.abs(Number(result.share) - (100 * expectedSelected) / expectedTotal) <
      1e-6,
  );
  assert.equal((await viewer.queryChart(dashboard.id, "months")).rowCount, 1);
  const filtered = await viewer.queryChart(dashboard.id, "summary", [
    { field: "amount", op: "gt", value: Math.max(...amounts) },
  ]);
  assert.equal(filtered.rowCount, 0); // Aggregate expression rejects the empty-input count row.
  const csv = await viewer.exportChart(dashboard.id, "summary");
  assert.ok(!csv.content.includes("99000") && !csv.content.includes("99999"));
  const saved = await viewer.getDashboard(dashboard.id);
  assert.deepEqual(saved.charts[0].query.where, query.where);
  const adminResult = await client.query(query);
  assert.ok(Number(adminResult.rows[0].other_tenant) > 0);
  await assert.rejects(
    client.query({
      ...query,
      where: { any: [{ field: "unregistered", op: "eq", value: 1 }] },
    }),
    (e) => e instanceof ApiError && e.code === "INVALID_COLUMN",
  );
  // Empty sets retain their leaf semantics inside groups, with NULL membership explicit.
  const nullRows = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "eq", value: "alpha" }],
    where: {
      any: [
        { field: "amount", op: "in", value: [] },
        { field: "occurred_at", op: "in", value: [null] },
      ],
    },
  });
  assert.equal(
    nullRows.rowCount,
    raw.rows.filter((r) => r.occurred_at === null).length,
  );
}
