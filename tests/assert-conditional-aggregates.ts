import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";
import type { Query, Filter } from "@flash_board/schema";
export async function assertConditionalAggregates(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const policy: Filter = { field: tenant, op: "eq", value: "alpha" };
  const condition: Filter = { field: "amount", op: "gte", value: 20 };
  const raw = await client.query({ datasetId, filters: [policy] });
  const values = raw.rows.map((r) => Number(r.amount)).filter((n) => n >= 20);
  const filters = [condition];
  const query: Query = {
    datasetId,
    metrics: [
      { op: "count", as: "all_rows" },
      { op: "count", as: "matched", filters },
      ...(["sum", "avg", "min", "max", "count_distinct"] as const).map(
        (op) => ({ op, field: "amount", as: op, filters }),
      ),
      {
        op: "sum",
        field: "amount",
        as: "none",
        filters: [{ field: tenant, op: "eq", value: "absent" }],
      },
      {
        op: "count",
        as: "other_tenant",
        filters: [{ field: tenant, op: "eq", value: "beta" }],
      },
      {
        op: "count",
        as: "injection",
        filters: [{ field: tenant, op: "eq", value: "alpha' OR 1=1 --" }],
      },
      {
        op: "count",
        as: "null_dates",
        filters: [{ field: "occurred_at", op: "in", value: [null] }],
      },
      {
        op: "count",
        field: "occurred_at",
        as: "count_null",
        filters: [{ field: "occurred_at", op: "eq", value: null }],
      },
      {
        op: "count",
        as: "dated",
        filters: [{ field: "occurred_at", op: "not_in", value: [null] }],
      },
    ],
    ratios: [
      { numerator: "matched", denominator: "all_rows", as: "rate", scale: 100 },
    ],
  };
  const d = await client.createDashboard({
    title: "Conditional metrics",
    filters: [{ field: "amount", type: "number", label: "Amount", op: "gte" }],
    charts: [
      { id: "metrics", title: "Conditional totals", type: "table", query },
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
  const result = await viewer.queryChart(d.id, "metrics");
  const row = result.rows[0];
  assert.equal(Number(row.all_rows), raw.rowCount);
  assert.equal(Number(row.matched), values.length);
  assert.equal(
    Number(row.sum),
    values.reduce((a, b) => a + b, 0),
  );
  // MySQL/MariaDB AVG(DECIMAL(18,2)) returns six fractional digits with the
  // default div_precision_increment=4; preserve that exact driver string.
  assert.ok(
    Math.abs(
      Number(row.avg) - values.reduce((a, b) => a + b, 0) / values.length,
    ) < 1e-6,
    `Average ${String(row.avg)} must agree within the fixture's decimal precision`,
  );
  assert.equal(Number(row.min), Math.min(...values));
  assert.equal(Number(row.max), Math.max(...values));
  assert.equal(Number(row.count_distinct), new Set(values).size);
  assert.equal(row.none, null);
  assert.equal(Number(row.other_tenant), 0);
  assert.equal(Number(row.injection), 0);
  assert.equal(Number(row.null_dates), 1);
  assert.equal(Number(row.count_null), 0);
  assert.equal(Number(row.dated), raw.rowCount - 1);
  assert.ok(
    Math.abs(Number(row.rate) - (100 * values.length) / raw.rowCount) < 1e-8,
  );
  assert.equal(
    Number((await client.queryChart(d.id, "metrics")).rows[0].other_tenant),
    1,
  );
  const interactive: Filter = { field: "amount", op: "gte", value: 30 };
  assert.deepEqual(
    (await viewer.queryChart(d.id, "metrics", [interactive])).rows,
    (await client.query({ ...query, filters: [policy, interactive] })).rows,
  );
  const empty = (
    await client.query({
      ...query,
      filters: [{ field: tenant, op: "eq", value: "absent" }],
    })
  ).rows[0];
  for (const field of ["sum", "avg", "min", "max", "none", "rate"])
    assert.equal(empty[field], null);
  for (const field of ["all_rows", "matched", "count_distinct"])
    assert.equal(Number(empty[field]), 0);
  const timed = await client.query({
    ...query,
    filters: [policy],
    timeDimensions: [{ field: "occurred_at", grain: "month", as: "month" }],
    orderBy: [{ field: "month", direction: "asc", nulls: "last" }],
  });
  assert.equal(
    timed.rows.reduce((n, r) => n + Number(r.matched), 0),
    values.length,
  );
  assert.equal((await viewer.exportChart(d.id, "metrics")).rowCount, 1);
  await assert.rejects(
    client.query({
      ...query,
      metrics: [
        {
          op: "count",
          as: "x",
          filters: [{ field: "not_registered", op: "eq", value: 1 }],
        },
      ],
      ratios: [],
    }),
    (e) => e instanceof ApiError && e.status === 400,
  );
  await client.deleteDashboard(d.id);
}
