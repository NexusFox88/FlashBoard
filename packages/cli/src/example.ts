import { dashboardInputSchema } from "@flash_board/schema";
export function exampleDashboard(datasetId: string) {
  return dashboardInputSchema.parse({
    title: "Sales overview",
    description: "Synthetic sales by country and month",
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [
      {
        id: "countries",
        title: "Revenue by country",
        type: "bar",
        x: "country",
        y: "revenue",
        query: {
          datasetId,
          dimensions: ["country"],
          metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
          orderBy: [{ field: "revenue", direction: "desc" }],
        },
      },
      {
        id: "monthly",
        title: "Monthly revenue",
        type: "line",
        x: "month",
        y: "revenue",
        query: {
          datasetId,
          dimensions: ["month"],
          metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
          orderBy: [{ field: "month", direction: "asc" }],
        },
      },
      {
        id: "sales",
        title: "Sales records",
        type: "table",
        query: {
          datasetId,
          dimensions: ["id", "country", "month", "revenue"],
          orderBy: [{ field: "id", direction: "asc" }],
          limit: 100,
        },
      },
    ],
  });
}
