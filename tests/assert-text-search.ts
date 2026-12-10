import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";

/** Shared real-engine contract: literal search, scope and aggregate NULL semantics. */
export async function assertTextSearch(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const all = await client.query({ datasetId });
  const alpha = all.rows.filter((row) => row[tenant] === "alpha");
  assert.ok(alpha.length > 0 && alpha.length < all.rowCount);
  for (const needle of [
    "ph",
    "PHA",
    "%",
    "_",
    "[a]",
    "\\",
    "' OR 1=1 --",
    "",
    "中",
  ]) {
    const found = await client.query({
      datasetId,
      filters: [{ field: tenant, op: "contains", value: needle }],
    });
    assert.equal(
      found.rowCount,
      all.rows.filter(
        (row) =>
          typeof row[tenant] === "string" &&
          (row[tenant] as string).includes(needle),
      ).length,
    );
  }
  const definition = {
    title: "Literal search",
    filters: [
      {
        field: tenant,
        type: "text" as const,
        label: "Tenant text",
        op: "contains" as const,
      },
    ],
    charts: [
      {
        id: "rows",
        title: "Rows",
        type: "table" as const,
        query: {
          datasetId,
          where: {
            any: [
              { field: tenant, op: "contains" as const, value: "alpha" },
              { field: tenant, op: "contains" as const, value: "beta" },
            ],
          },
        },
      },
    ],
  };
  await client.validateDashboard(definition);
  const saved = await client.createDashboard(definition);
  const session = await client.createEmbed(saved.id, {
    allowedOrigins: ["http://localhost:4173"],
    rowFilters: [{ field: tenant, op: "contains", value: "alp" }],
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
  const scoped = await viewer.queryChart(saved.id, "rows", [
    { field: tenant, op: "contains", value: "ph" },
  ]);
  assert.equal(scoped.rowCount, alpha.length);
  assert.ok(scoped.rows.every((row) => row[tenant] === "alpha"));
  assert.equal(
    (
      await viewer.queryChart(saved.id, "rows", [
        { field: tenant, op: "contains", value: "beta" },
      ])
    ).rowCount,
    0,
  );
  const exported = await viewer.exportChart(saved.id, "rows", [
    { field: tenant, op: "contains", value: "ph" },
  ]);
  assert.equal(exported.rowCount, alpha.length);
  assert.ok(!exported.content.includes("beta"));
  await assert.rejects(
    viewer.queryChart(saved.id, "rows", [
      { field: "amount", op: "contains", value: "1" },
    ]),
    (e: unknown) => e instanceof ApiError && e.code === "INVALID_FILTER",
  );
  const aggregates = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "contains", value: "alp" }],
    metrics: [
      { field: tenant, op: "min", as: "label" },
      {
        op: "count",
        as: "beta_count",
        where: { field: tenant, op: "contains", value: "beta" },
      },
    ],
    aggregateWhere: { field: "label", op: "contains", value: "ph" },
  });
  assert.equal(aggregates.rows[0].label, "alpha");
  assert.equal(Number(aggregates.rows[0].beta_count), 0);
  const nulls = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "eq", value: "missing" }],
    metrics: [{ field: tenant, op: "min", as: "label" }],
    aggregateFilters: [{ field: "label", op: "contains", value: "" }],
  });
  assert.equal(
    nulls.rowCount,
    0,
    "NULL does not contain even the empty string",
  );
  await client.deleteDashboard(saved.id);
}
