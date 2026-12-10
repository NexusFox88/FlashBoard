import { assertJoins } from "./assert-joins.js";
import { assertTextSearch } from "./assert-text-search.js";
import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";
import type { Filter } from "@flash_board/schema";
/** An IN set and its NOT_IN complement must partition the same authorized rows. */
export async function assertExclusions(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  await assertTextSearch(client, baseUrl, datasetId, tenant);
  await assertJoins(client, baseUrl, datasetId, tenant);
  const all = await client.query({ datasetId });

  // Amount sets avoid backend-dependent timestamp input parsing; nullable dates use NULL sets.
  for (const [field, values] of [
    ["amount", []],
    ["amount", [Number(all.rows[0].amount)]],
    ["amount", [Number(all.rows[0].amount), null]],
    ["occurred_at", [null]],
    [tenant, ["US' OR 1=1 --"]],
  ] as [string, (string | number | boolean | null)[]][]) {
    const result = await client.query({
      datasetId,
      filters: [{ field, op: "in", value: values }],
    });
    const complement = await client.query({
      datasetId,
      filters: [{ field, op: "not_in", value: values }],
    });
    assert.equal(result.rowCount + complement.rowCount, all.rowCount);
    const excluded = new Set(result.rows.map((r) => JSON.stringify(r)));
    assert.ok(complement.rows.every((r) => !excluded.has(JSON.stringify(r))));
  }

  const count = await client.query({
    datasetId,
    metrics: [{ op: "count", as: "n" }],
    aggregateFilters: [{ field: "n", op: "not_in", value: [0, null] }],
  });
  assert.equal(Number(count.rows[0].n), all.rowCount);
  const empty = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "in", value: [] }],
    metrics: [{ field: "amount", op: "sum", as: "total" }],
    aggregateFilters: [{ field: "total", op: "not_in", value: [0] }],
  });
  assert.equal(empty.rowCount, 1);
  assert.equal(empty.rows[0].total, null);
  for (const value of [[null], [0, null]]) {
    assert.equal(
      (
        await client.query({
          datasetId,
          filters: [{ field: tenant, op: "in", value: [] }],
          metrics: [{ field: "amount", op: "sum", as: "total" }],
          aggregateFilters: [{ field: "total", op: "not_in", value }],
        })
      ).rowCount,
      0,
    );
  }

  const saved = await client.createDashboard({
    title: "Exclusion policy",
    filters: [{ field: "amount", type: "number", label: "Amount" }],
    charts: [
      { id: "rows", title: "Rows", type: "table", query: { datasetId } },
    ],
  });
  const session = await client.createEmbed(saved.id, {
    allowedOrigins: ["http://localhost:4173"],
    rowFilters: [{ field: tenant, op: "not_in", value: ["beta", null] }],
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
  const scoped = await viewer.queryChart(saved.id, "rows");
  assert.ok(scoped.rowCount > 0);
  assert.ok(scoped.rows.every((r) => r[tenant] === "alpha"));
  const interactive: Filter = {
    field: "amount",
    op: "not_in",
    value: [Number(scoped.rows[0].amount), null],
  };
  const filtered = await viewer.queryChart(saved.id, "rows", [interactive]);
  assert.ok(
    filtered.rows.every(
      (r) =>
        Number(r.amount) !== Number(scoped.rows[0].amount) &&
        r[tenant] === "alpha",
    ),
  );
  assert.equal(
    (await viewer.exportChart(saved.id, "rows", [interactive])).rowCount,
    filtered.rowCount,
  );
  await assert.rejects(
    viewer.queryChart(saved.id, "rows", [
      { field: tenant, op: "not_in", value: [] },
    ]),
    (e: unknown) => e instanceof ApiError && e.code === "INVALID_FILTER",
  );
  await client.deleteDashboard(saved.id);
}
