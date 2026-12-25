import assert from "node:assert/strict";
import { createClient, ApiError, type DatasetInput } from "@flash_board/client";

/** Real-engine public contract, including SQL NULL keys and flat aliased output. */
export async function assertJoins(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const original = (await client.listDatasets()).find(
    (d) => d.id === datasetId,
  )!;
  assert.equal(
    (await client.getConnectionConnector(original.connectionId)).capabilities
      ?.joins,
    true,
  );
  assert.ok(original.schema && original.table);
  const input: DatasetInput = {
    name: "Joined events",
    connectionId: original.connectionId,
    schema: original.schema,
    table: original.table,
    columns: [tenant, "amount", "occurred_at", "lookup_amount", "label.value"],
    joins: [
      {
        type: "left",
        schema: original.schema,
        table: original.table,
        on: [
          { base: "amount", joined: "amount" },
          { base: tenant, joined: tenant },
          { base: "occurred_at", joined: "occurred_at" },
        ],
        columns: [
          { field: "amount", as: "lookup_amount" },
          { field: tenant, as: "label.value" },
        ],
      },
    ],
  };
  const source = await client.createDataset(input);
  const existing = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "eq", value: "alpha" }],
  });
  const matching = existing.rows.filter((r) => r.occurred_at !== null);
  assert.ok(matching.length > 0 && matching.length < existing.rowCount);
  const check = await client.checkDataset(source.id);
  assert.equal(check.status, "ok");
  assert.equal(check.relations?.length, 2);
  const rows = await client.query({
    datasetId: source.id,
    filters: [{ field: tenant, op: "eq", value: "alpha" }],
  });
  assert.equal(rows.rowCount, existing.rowCount);
  assert.deepEqual(rows.columns, input.columns);
  for (const row of rows.rows) {
    assert.equal(row["label.value"], row.occurred_at === null ? null : "alpha");
    assert.equal(row.lookup_amount === null, row.occurred_at === null);
    if (row.lookup_amount !== null)
      assert.equal(Number(row.lookup_amount), Number(row.amount));
  }
  const aggregates = await client.query({
    datasetId: source.id,
    dimensions: ["label.value"],
    metrics: [{ op: "sum", field: "lookup_amount", as: "total" }],
    filters: [{ field: tenant, op: "eq", value: "alpha" }],
    orderBy: [{ field: "label.value", direction: "asc", nulls: "last" }],
  });
  assert.equal(
    Number(aggregates.rows[0].total),
    matching.reduce((n, r) => n + Number(r.amount), 0),
  );
  assert.equal(aggregates.rows[1]["label.value"], null);
  assert.equal(aggregates.rows[1].total, null);
  const saved = await client.createDashboard({
    title: "Joined scope",
    filters: [{ field: "label.value", label: "Matched tenant", type: "text" }],
    charts: [
      {
        id: "rows",
        title: "Joined rows",
        type: "table",
        query: {
          datasetId: source.id,
          where: {
            any: [
              { field: tenant, op: "eq", value: "alpha" },
              { field: tenant, op: "eq", value: "beta" },
            ],
          },
          orderBy: [{ field: "amount", direction: "asc" }],
        },
      },
    ],
  });
  const session = await client.createEmbed(saved.id, {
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
  assert.equal(
    (await viewer.queryChart(saved.id, "rows")).rowCount,
    existing.rowCount,
  );
  assert.equal(
    (
      await viewer.queryChart(saved.id, "rows", [
        { field: "label.value", op: "eq", value: "beta" },
      ])
    ).rowCount,
    0,
  );
  const csv = await viewer.exportChart(saved.id, "rows", [
    { field: "label.value", op: "eq", value: "alpha" },
  ]);
  assert.equal(csv.rowCount, matching.length);
  assert.ok(!csv.content.includes("beta"));
  const bad = structuredClone(input);
  bad.joins![0].on[0].joined = "not_a_real_join_key";
  await assert.rejects(
    client.updateDataset(source.id, bad, {
      expectedVersion: (await client.getAssetRevision("dataset", source.id))
        .version,
    }),
    (e: unknown) => e instanceof ApiError && e.code === "INVALID_DATASET",
  );
  assert.equal(
    (await viewer.queryChart(saved.id, "rows")).rowCount,
    existing.rowCount,
    "failed updates preserve the prior capability",
  );
  await client.updateDataset(
    source.id,
    { ...input, name: "Renamed" },
    {
      expectedVersion: (await client.getAssetRevision("dataset", source.id))
        .version,
    },
  );
  assert.equal(
    (await viewer.queryChart(saved.id, "rows")).rowCount,
    existing.rowCount,
    "rename preserves the capability",
  );
  const inner = structuredClone(input);
  inner.joins![0].type = "inner";
  await client.updateDataset(source.id, inner, {
    expectedVersion: (await client.getAssetRevision("dataset", source.id))
      .version,
  });
  await assert.rejects(
    viewer.queryChart(saved.id, "rows"),
    (e: unknown) => e instanceof ApiError && e.status === 403,
  );
  assert.equal(
    (
      await client.query({
        datasetId: source.id,
        filters: [{ field: tenant, op: "eq", value: "alpha" }],
      })
    ).rowCount,
    matching.length,
  );
  await client.deleteDashboard(saved.id);
  await client.deleteDataset(source.id);
}
