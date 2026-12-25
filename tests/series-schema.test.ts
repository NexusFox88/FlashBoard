import { test } from "node:test";
import assert from "node:assert/strict";
import { chartSchema, describeInputSchema } from "@flash_board/schema";
import { parseMetadata } from "../apps/server/src/metadata.js";
const chart = {
  id: "c",
  title: "Comparison",
  type: "bar",
  x: "country",
  series: [{ field: "amount", label: "Revenue", color: "#087f74" }],
  query: { datasetId: "d" },
};
test("series schema bounds fields, colors and chart modes and exposes authoring shape", () => {
  assert.ok(chartSchema.safeParse(chart).success);
  assert.ok(
    JSON.stringify(describeInputSchema("dashboard")).includes('"series"'),
  );
  for (const input of [
    { ...chart, y: "amount" },
    { ...chart, x: undefined },
    { ...chart, type: "table" },
    { ...chart, type: "metric" },
    { ...chart, series: [] },
    { ...chart, series: Array(9).fill(chart.series[0]) },
    { ...chart, series: [chart.series[0], chart.series[0]] },
    {
      ...chart,
      series: [{ field: "amount", color: "url(https://tracker.test)" }],
    },
    { ...chart, series: [{ field: "amount", label: "  " }] },
  ])
    assert.equal(chartSchema.safeParse(input).success, false);
  assert.ok(
    chartSchema.safeParse({
      id: "legacy",
      title: "Legacy",
      type: "line",
      x: "country",
      y: "amount",
      query: { datasetId: "d" },
    }).success,
  );
});
test("persisted series fields are checked against projected query outputs", () => {
  const state = {
    connections: [
      { id: "c", name: "C", secret: Buffer.alloc(32).toString("base64") },
    ],
    datasets: [
      {
        id: "d",
        name: "D",
        connectionId: "c",
        schema: "s",
        table: "t",
        columns: ["country", "amount", "tenant"],
      },
    ],
    dashboards: [
      {
        id: "dash",
        title: "Dashboard",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        charts: [chart],
      },
    ],
  };
  assert.equal(
    parseMetadata(state).dashboards[0].charts[0].series![0].field,
    "amount",
  );
  assert.throws(() =>
    parseMetadata({
      ...state,
      datasets: [{ ...state.datasets[0], columns: ["country", "tenant"] }],
    }),
  );
  assert.throws(() =>
    parseMetadata({
      ...state,
      dashboards: [
        {
          ...state.dashboards[0],
          charts: [
            { ...chart, query: { datasetId: "d", dimensions: ["country"] } },
          ],
        },
      ],
    }),
  );
});
