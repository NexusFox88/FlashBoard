import { assertExpressions } from "./assert-expressions.js";
import { assertSeries } from "./assert-series.js";
import { assertConditionalAggregates } from "./assert-conditional-aggregates.js";
import { assertRatios } from "./assert-ratios.js";
import assert from "node:assert/strict";
import { createClient } from "@flash_board/client";
import type { Query } from "@flash_board/schema";

export async function assertAggregates(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenantField: string,
  expected: { sum: number; dates: number },
) {
  await assertExpressions(client, baseUrl, datasetId, tenantField);
  await assertSeries(client, baseUrl, datasetId, tenantField);
  await assertRatios(client, baseUrl, datasetId, tenantField);
  await assertConditionalAggregates(client, baseUrl, datasetId, tenantField);
  const query: Query = {
    datasetId,
    metrics: [
      { field: "amount", op: "sum", as: "amount" },
      { field: tenantField, op: "count_distinct", as: "unique_tenants" },
      { field: "occurred_at", op: "count_distinct", as: "unique_dates" },
    ],
  };
  const dashboard = await client.createDashboard({
    title: "Aggregate boundaries",
    charts: [
      {
        id: "single-tenant",
        title: "Single tenant",
        type: "table",
        query: {
          ...query,
          aggregateFilters: [
            { field: "unique_tenants", op: "in", value: [1, null] },
          ],
          orderBy: [{ field: "amount", direction: "desc", nulls: "last" }],
          limit: 1,
        },
      },
      {
        id: "large",
        title: "Large totals",
        type: "metric",
        y: "amount",
        query: {
          ...query,
          aggregateFilters: [{ field: "amount", op: "gt", value: 50000 }],
        },
      },
    ],
  });
  const session = await client.createEmbed(dashboard.id, {
    allowedOrigins: ["http://localhost:4173"],
    rowFilters: [{ field: tenantField, op: "eq", value: "alpha" }],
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
  // Global data has two tenants, so it fails the one-tenant aggregate condition.
  assert.equal(
    (await client.queryChart(dashboard.id, "single-tenant")).rowCount,
    0,
  );
  assert.equal((await client.queryChart(dashboard.id, "large")).rowCount, 1);
  const scoped = await viewer.queryChart(dashboard.id, "single-tenant");
  assert.equal(scoped.rowCount, 1);
  assert.equal(Number(scoped.rows[0].amount), expected.sum);
  assert.equal(Number(scoped.rows[0].unique_tenants), 1);
  assert.equal(Number(scoped.rows[0].unique_dates), expected.dates);
  assert.equal((await viewer.queryChart(dashboard.id, "large")).rowCount, 0);
  assert.equal(
    (await viewer.exportChart(dashboard.id, "single-tenant")).rowCount,
    1,
  );
  const empty = await client.query({
    ...query,
    filters: [{ field: tenantField, op: "eq", value: "not-a-tenant" }],
    aggregateFilters: [
      { field: "unique_tenants", op: "eq", value: 0 },
      { field: "amount", op: "eq", value: null },
    ],
  });
  assert.equal(empty.rowCount, 1);
  assert.equal(empty.rows[0].amount, null);
  assert.equal(Number(empty.rows[0].unique_dates), 0);
  const grouped = await client.query({
    datasetId,
    dimensions: [tenantField],
    metrics: [{ field: "amount", op: "sum", as: "total" }],
    aggregateFilters: [{ field: "total", op: "lt", value: 50000 }],
    orderBy: [{ field: "total", direction: "asc" }],
    limit: 1,
  });
  assert.equal(grouped.rows[0][tenantField], "alpha");
  assert.equal(Number(grouped.rows[0].total), expected.sum);
  await client.deleteDashboard(dashboard.id);
}
