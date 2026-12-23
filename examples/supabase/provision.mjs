import { createClient } from "@flash_board/client";
export async function provision(baseUrl, env) {
  const admin = createClient({ baseUrl, token: env.BOOTSTRAP });
  const source = await admin.createConnection({
    name: "Supabase Postgres",
    connectionString:
      "postgresql://reporter:" + env.PG_READER + "@warehouse:5432/postgres",
  });
  const data = await admin.createDataset({
    name: "Orders",
    connectionId: source.id,
    schema: "public",
    table: "orders",
    columns: ["tenant", "month", "country", "amount"],
  });
  const board = await admin.createDashboard({
    title: "Revenue",
    charts: [
      {
        id: "monthly",
        type: "bar",
        title: "Monthly revenue",
        x: "month",
        y: "revenue",
        query: {
          datasetId: data.id,
          dimensions: ["month", "country"],
          metrics: [{ op: "sum", field: "amount", as: "revenue" }],
          orderBy: [{ field: "month", direction: "asc" }],
        },
      },
    ],
  });
  const issuer = await admin.createServiceCredential({
    name: "Sales portal",
    connectionIds: [source.id],
    scopes: ["embeds:write"],
    expiresIn: 3600,
  });
  return { BI_URL: baseUrl, DASHBOARD: board.id, ISSUER: issuer.token };
}
