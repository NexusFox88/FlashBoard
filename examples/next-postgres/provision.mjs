import assert from "node:assert/strict";
import { createClient } from "@flash_board/client";

export async function provision(baseUrl, env) {
  const admin = createClient({ baseUrl, token: env.BOOTSTRAP });
  const connection = await admin.createConnection({
    name: "Orders",
    connectionString:
      "postgresql://reporter:" + env.PG_READER + "@warehouse:5432/postgres",
  });
  const grant = await admin.createServiceCredential({
    name: "Sample dashboard author",
    scopes: [
      "catalog:read",
      "datasets:read",
      "datasets:write",
      "dashboards:read",
      "dashboards:write",
      "queries:execute",
    ],
    connectionIds: [connection.id],
    expiresIn: 900,
  });
  const author = createClient({ baseUrl, token: grant.token });
  const visible = await author.listConnections();
  assert.deepEqual(
    visible.map((c) => c.id),
    [connection.id],
  );
  assert(!JSON.stringify(visible).includes(env.PG_READER));
  const { id: boardId, analytics } = await authorDashboard(
    author,
    connection.id,
  );
  await assert.rejects(
    () =>
      author.createEmbed(boardId, {
        expiresIn: 300,
        allowedOrigins: [baseUrl],
        permissions: {},
      }),
    { status: 403 },
  );
  await admin.revokeServiceCredential(grant.credential.id);
  await assert.rejects(() => author.listConnections(), { status: 401 });
  const issuer = await admin.createServiceCredential({
    name: "Next.js host",
    connectionIds: [connection.id],
    scopes: ["embeds:write"],
    expiresIn: 3600,
  });
  return {
    authorToken: grant.token,
    config: {
      BI_URL: baseUrl,
      ISSUER: issuer.token,
      DASHBOARD: boardId,
      GRANT: JSON.stringify(analytics),
    },
  };
}

export async function authorDashboard(author, connectionId) {
  const dataset = await author.createDataset({
    name: "Sales",
    connectionId,
    schema: "public",
    table: "orders",
    columns: ["id", "tenant", "country", "amount"],
  });
  const view = await author.createSemanticView({
    name: "Order revenue",
    datasetId: dataset.id,
    grain: { kind: "rows", keys: ["id"] },
    dimensions: [{ field: "country", type: "string", label: "Country" }],
    metrics: [
      {
        kind: "aggregate",
        id: "revenue",
        label: "Revenue",
        op: "sum",
        field: "amount",
      },
      {
        kind: "aggregate",
        id: "private_count",
        label: "Internal order count",
        op: "count",
      },
    ],
  });
  const analytics = {
    viewId: view.id,
    metrics: ["revenue"],
    dimensions: ["country"],
    filters: ["country"],
    grains: [],
  };
  const query = {
    datasetId: dataset.id,
    semantic: { viewId: view.id, metrics: ["revenue"] },
  };
  const board = await author.createDashboard({
    title: "Order revenue",
    permissions: { analytics, filters: true },
    charts: [
      { id: "total", type: "metric", title: "Revenue", y: "revenue", query },
      {
        id: "markets",
        type: "bar",
        title: "Country",
        x: "country",
        y: "revenue",
        query: { ...query, dimensions: ["country"] },
      },
    ],
  });
  return { id: board.id, analytics };
}
