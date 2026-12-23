import { createClient } from "@flash_board/client";

export async function provision(baseUrl, env) {
  const admin = createClient({ baseUrl, token: env.BOOTSTRAP });
  const connection = await admin.createConnection({
    name: "Orders",
    connectionString:
      "postgresql://reporter:" + env.PG_READER + "@warehouse:5432/postgres",
  });
  const dataset = await admin.createDataset({
    name: "Sales",
    connectionId: connection.id,
    schema: "public",
    table: "orders",
    columns: ["id", "tenant", "country", "amount"],
  });
  const view = await admin.createSemanticView({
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
  const board = await admin.createDashboard({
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
  const issuer = await admin.createServiceCredential({
    name: "Next.js host",
    connectionIds: [connection.id],
    scopes: ["embeds:write"],
    expiresIn: 3600,
  });
  return {
    BI_URL: baseUrl,
    ISSUER: issuer.token,
    DASHBOARD: board.id,
    GRANT: JSON.stringify(analytics),
  };
}
