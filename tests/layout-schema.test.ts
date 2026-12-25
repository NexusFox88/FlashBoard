import { test } from "node:test";
import assert from "node:assert/strict";
import { chartSchema, describeInputSchema } from "@flash_board/schema";
import { parseMetadata } from "../apps/server/src/metadata.js";
const chart = {
  id: "c",
  title: "Orders",
  type: "table",
  query: { datasetId: "d" },
};
test("layout is optional, bounded declarative data with discoverable authoring schema", () => {
  assert.equal(chartSchema.parse(chart).layout, undefined);
  for (const span of [3, 4, 6, 8, 9, 12])
    assert.deepEqual(
      chartSchema.parse({ ...chart, layout: { span, newRow: true } }).layout,
      { span, newRow: true },
    );
  for (const layout of [
    { span: 0 },
    { span: 13 },
    { span: 3.5 },
    { span: "6" },
    { newRow: "true" },
    { style: "position:fixed" },
    null,
  ])
    assert.equal(chartSchema.safeParse({ ...chart, layout }).success, false);
  const shape = JSON.stringify(describeInputSchema("dashboard"));
  assert.ok(shape.includes('"layout"') && shape.includes('"newRow"'));
});
test("metadata round-trips chart layout and rejects malformed saved layouts", () => {
  const state = {
    schemaVersion: 2,
    connections: [
      { id: "c", name: "C", secret: Buffer.alloc(32).toString("base64") },
    ],
    datasets: [
      {
        id: "d",
        name: "D",
        connectionId: "c",
        schema: "main",
        table: "orders",
        columns: ["amount"],
      },
    ],
    dashboards: [
      {
        id: "dash",
        title: "Orders",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        charts: [{ ...chart, layout: { span: 12, newRow: true } }],
      },
    ],
  };
  assert.deepEqual(parseMetadata(state).dashboards[0].charts[0].layout, {
    span: 12,
    newRow: true,
  });
  state.dashboards[0].charts[0].layout.span = 13;
  assert.throws(() => parseMetadata(state));
});
