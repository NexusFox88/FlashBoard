import { createQueryDashboard } from "@flash_board/sdk";
import { authorize, orders, totals } from "./orders.mjs";

const metricNames = Object.keys(totals);
export const dashboard = createQueryDashboard(
  {
    scope: ["team"],
    key: ["id"],
    dimensions: [
      { field: "day", type: "date", filterable: true },
      { field: "region", type: "string", filterable: true },
      { field: "product", type: "string", filterable: true },
    ],
    metrics: totals,
    eligible: { margin: (row) => row.cost != null },
    charts: [
      ...metricNames.map((name) => ({
        id: name,
        title: name,
        type: "metric",
        metric: name,
        ...(name === "margin"
          ? {
              explain: {
                formula: "Profit ÷ priced revenue",
                description: "Orders with unknown cost are excluded.",
                numerator: "profit",
                denominator: "revenue",
              },
              details: ["id", "amount", "cost"],
            }
          : {}),
      })),
      {
        id: "byRegion",
        title: "Revenue by region",
        type: "bar",
        metric: "revenue",
        dimension: "region",
        limit: 1000,
        details: ["id", "amount", "cost"],
      },
    ],
  },
  {
    authorize: (context) => authorize(context.viewer),
    load: ({ scope, limit }) => orders(scope.team, limit),
  },
);

function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
}

export async function report(viewer, input = {}) {
  if (
    input === null ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (key) => !["from", "to", "region", "product", "detail"].includes(key),
    )
  ) {
    throw new TypeError("Invalid report input");
  }
  const filters = [];
  for (const [key, op] of [
    ["from", "gte"],
    ["to", "lt"],
  ]) {
    if (Object.hasOwn(input, key)) {
      if (!validDay(input[key])) throw new TypeError("Invalid date");
      filters.push({ field: "day", op, value: input[key] });
    }
  }
  if (Object.hasOwn(input, "region")) {
    if (typeof input.region !== "string") throw new TypeError("Invalid region");
    filters.push({ field: "region", op: "eq", value: input.region });
  }
  if (Object.hasOwn(input, "product")) {
    if (typeof input.product !== "string")
      throw new TypeError("Invalid product");
    filters.push({ field: "product", op: "eq", value: input.product });
  }
  if (Object.hasOwn(input, "detail") && typeof input.detail !== "boolean") {
    throw new TypeError("Invalid detail");
  }
  const context = { viewer };
  if (input.detail) {
    const records = [];
    let index = 0;
    let page;
    do {
      const result = await dashboard.run(context, {
        filters,
        drill: { chartId: "byRegion", index },
      });
      const chart = result.charts[0];
      records.push(...chart.data.rows);
      page = chart.page;
      index++;
    } while (page?.canAdvance);
    return records;
  }
  const result = await dashboard.run(context, { filters });
  const output = {};
  for (const chart of result.charts) {
    if (chart.id === "byRegion") {
      output.byRegion = [...chart.data.rows];
      let page = chart.page;
      while (page?.canAdvance) {
        const next = await dashboard.run(context, {
          filters,
          page: { chartId: "byRegion", index: page.index + 1 },
        });
        output.byRegion.push(...next.charts[0].data.rows);
        page = next.charts[0].page;
      }
    } else output[chart.id] = chart.data.rows[0]?.[chart.id] ?? null;
  }
  return output;
}
