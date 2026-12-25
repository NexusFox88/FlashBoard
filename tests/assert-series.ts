import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";
import type { DashboardInput } from "@flash_board/schema";
export async function assertSeries(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const definition: DashboardInput = {
    title: "Multiple measures",
    filters: [
      { field: "amount", label: "Minimum amount", type: "number", op: "gte" },
    ],
    charts: [
      {
        layout: { span: 8, newRow: true },
        id: "compare",
        title: "Amount and qualified subtotal",
        type: "bar",
        x: "period",
        series: [
          { field: "total", label: "Total", color: "#2e5bff" },
          { field: "us", label: "Amount ≥ 20", color: "#087f74" },
        ],
        query: {
          datasetId,
          timeDimensions: [
            { field: "occurred_at", grain: "month", as: "period" },
          ],
          metrics: [
            { op: "sum", field: "amount", as: "total" },
            {
              op: "sum",
              field: "amount",
              as: "us",
              filters: [{ field: "amount", op: "gte", value: 20 }],
            },
          ],
          orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
        },
      },
    ],
  };
  await client.validateDashboard(definition);
  const invalid = structuredClone(definition);
  invalid.charts[0].series![1].field = "unregistered";
  await assert.rejects(
    client.validateDashboard(invalid),
    (e) => e instanceof ApiError && e.code === "INVALID_COLUMN",
  );
  await assert.rejects(
    client.createDashboard(invalid),
    (e) => e instanceof ApiError && e.code === "INVALID_COLUMN",
  );
  const saved = await client.createDashboard(definition);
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
  assert.deepEqual(
    (await viewer.getDashboard(saved.id)).charts[0].series,
    definition.charts[0].series,
  );
  assert.deepEqual(
    (await viewer.getDashboard(saved.id)).charts[0].layout,
    definition.charts[0].layout,
  );
  const raw = await client.query({
    datasetId,
    filters: [{ field: tenant, op: "eq", value: "alpha" }],
  });
  const result = await viewer.queryChart(saved.id, "compare");
  assert.equal(
    result.rows.reduce((n, row) => n + Number(row.total), 0),
    raw.rows.reduce((n, row) => n + Number(row.amount), 0),
  );
  const filtered = await viewer.queryChart(saved.id, "compare", [
    { field: "amount", op: "gte", value: 20 },
  ]);
  assert.ok(filtered.rows.every((row) => Number(row.total) === Number(row.us)));
  const csv = await viewer.exportChart(saved.id, "compare");
  assert.ok(csv.content.startsWith('"period","total","us"'));
  assert.ok(!csv.content.includes("99000"));
}
