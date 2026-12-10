import assert from "node:assert/strict";
import { createClient, ApiError } from "@flash_board/client";
export async function assertPagination(
  client: ReturnType<typeof createClient>,
  baseUrl: string,
  datasetId: string,
  tenant: string,
) {
  const policy = { field: tenant, op: "eq" as const, value: "alpha" };
  const query = {
    datasetId,
    dimensions: ["amount"],
    orderBy: [{ field: "amount", direction: "asc" as const }],
    limit: 1,
  };
  const expected = await client.query({
    ...query,
    limit: 1000,
    filters: [policy],
  });
  const dashboard = await client.createDashboard({
    title: "Paged tenant rows",
    filters: [{ field: "amount", label: "Amount", type: "number", op: "gte" }],
    charts: [
      { id: "rows", title: "Rows", type: "table", query },
      {
        id: "groups",
        title: "Groups",
        type: "table",
        query: { ...query, metrics: [{ op: "count", as: "n" }] },
      },
      {
        id: "unsorted",
        title: "Unsorted",
        type: "table",
        query: { datasetId, limit: 1 },
      },
    ],
  });
  const session = await client.createEmbed(dashboard.id, {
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
  for (let page = 0; page < expected.rowCount; page++) {
    const result = await viewer.queryChart(dashboard.id, "rows", [], { page });
    assert.deepEqual(result.rows, [expected.rows[page]]);
    assert.equal(result.truncated, page + 1 < expected.rowCount);
    const direct = await client.query({
      ...query,
      filters: [policy],
      offset: page,
    });
    assert.deepEqual(direct.rows, result.rows);
  }
  assert.equal(
    (
      await viewer.queryChart(dashboard.id, "rows", [], {
        page: expected.rowCount,
      })
    ).rowCount,
    0,
  );
  const threshold = Number(expected.rows[1].amount);
  assert.deepEqual(
    (
      await viewer.queryChart(
        dashboard.id,
        "rows",
        [{ field: "amount", op: "gte", value: threshold }],
        { page: 0 },
      )
    ).rows,
    [expected.rows[1]],
  );
  const grouped = await viewer.queryChart(dashboard.id, "groups", [], {
    page: 1,
  });
  assert.equal(Number(grouped.rows[0].amount), threshold);
  assert.equal(Number(grouped.rows[0].n), 1);
  assert.ok(
    (
      await viewer.exportChart(dashboard.id, "rows", [], { page: 1 })
    ).content.includes(String(threshold)),
  );
  for (const page of [-1, 1.5, 100001])
    await assert.rejects(
      viewer.queryChart(dashboard.id, "rows", [], { page }),
      (e) => e instanceof ApiError && e.status === 400,
    );
  await assert.rejects(
    viewer.queryChart(dashboard.id, "unsorted", [], { page: 1 }),
    (e) => e instanceof ApiError && e.status === 400,
  );
  await assert.rejects(
    client.query({ datasetId, offset: 1 }),
    (e) => e instanceof ApiError && e.status === 400,
  );
  await client.deleteDashboard(dashboard.id);
}
