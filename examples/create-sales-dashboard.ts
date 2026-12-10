/** Run with: npx tsx examples/create-sales-dashboard.ts */
import { createClient, ApiError } from "@flash_board/client";
import { exampleDashboard } from "../packages/cli/src/example.ts";
async function main() {
  const token = process.env.ADMIN_TOKEN;
  const connectionString = process.env.PG_CONNECTION_STRING;
  if (!token || !connectionString)
    throw new Error("Set ADMIN_TOKEN and PG_CONNECTION_STRING.");
  const client = createClient({
    baseUrl: process.env.BASE_URL ?? "http://localhost:4170",
    token,
  });
  const connection = await client.createConnection({
    name: "Synthetic sales PostgreSQL",
    connectionString,
  });
  await client.testConnection(connection.id);
  const catalog = await client.catalog(connection.id);
  const table = catalog.tables.find(
    (t) => t.schema === "public" && t.name === "sales",
  );
  const columns = ["id", "country", "month", "revenue"];
  if (
    !table ||
    columns.some((column) => !table.columns.some((c) => c.name === column))
  )
    throw new Error(
      "Expected public.sales with id, country, month, revenue. Apply examples/sales.sql to an isolated database first.",
    );
  const dataset = await client.createDataset({
    name: "Sales",
    connectionId: connection.id,
    schema: "public",
    table: "sales",
    columns,
  });
  const preview = await client.query({
    datasetId: dataset.id,
    dimensions: ["country"],
    metrics: [{ op: "sum", field: "revenue", as: "revenue" }],
    limit: 10,
  });
  const dashboard = await client.createDashboard(exampleDashboard(dataset.id));
  console.log(JSON.stringify({ connection, dataset, preview, dashboard }));
}
main().catch((error) => {
  console.error(
    JSON.stringify(
      error instanceof ApiError
        ? error.toJSON()
        : {
            error: {
              code: "EXAMPLE_ERROR",
              message:
                error instanceof Error ? error.message : "Example failed",
            },
          },
    ),
  );
  process.exitCode = 1;
});
