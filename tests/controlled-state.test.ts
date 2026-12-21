import test from "node:test";
import assert from "node:assert/strict";
import type { Dashboard } from "@flash_board/schema";
import {
  applySelection,
  readSelection,
} from "../packages/react/src/controlled-state.js";
const dashboard: Dashboard = {
  id: "demo",
  createdAt: "",
  updatedAt: "",
  title: "Demo",
  permissions: {
    filters: true,
    comparison: true,
    drill: true,
    stateControls: ["market", "period"],
    statePaths: true,
  },
  filters: [
    { field: "market", type: "text", label: "Market" },
    { field: "price", type: "number", label: "Price" },
  ],
  dateFilters: [
    {
      id: "period",
      label: "Period",
      targets: [{ field: "day", type: "date", chartId: "sales" }],
    },
  ],
  charts: [
    {
      id: "sales",
      title: "Sales",
      type: "bar",
      x: "market",
      y: "sum",
      query: {
        datasetId: "orders",
        dimensions: ["market"],
        metrics: [{ op: "sum", field: "amount", as: "sum" }],
      },
      drilldown: { dimensions: ["region"] },
    },
  ],
};
test("G03 rejects the entire state when any input is invalid, reports paths and never echoes identity", () => {
  const base = { values: { market: "US" }, dates: {} };
  const before = structuredClone(base);
  for (const [field, patch] of Object.entries({
    "dates.period": {
      filters: { market: "EU" },
      dates: {
        period: { kind: "absolute", start: "2026-02-30", end: "2026-03-12" },
      },
    },
    "filters.price": { filters: { price: "99" } },
    "filters.market": { filters: { market: false } },
    "filters.tenant": { filters: { tenant: "beta" } },
    "drills.sales": { drills: { sales: { details: true, values: [] } } },
    version: { version: 2 },
    identity: { identity: "beta" },
  })) {
    assert.throws(
      () => applySelection(dashboard, base, { version: 1, ...patch }),
      (e) => e instanceof Error && e.message === field,
    );
    assert.deepEqual(base, before);
  }
});
test("G03 read-back is opt-in, round-trips authorized state and preserves private controls", () => {
  const initial = { values: { price: "5" }, dates: {} };
  const selected = applySelection(dashboard, initial, {
    version: 1,
    filters: { market: "US" },
    dates: {
      period: { kind: "absolute", start: "2026-03-10", end: "2026-03-11" },
    },
    drills: { sales: { values: ["US"] } },
  });
  const state = readSelection(dashboard, selected);
  assert.deepEqual(state.filters, { market: "US" });
  assert.deepEqual(state.drills, { sales: { values: ["US"] } });
  assert.deepEqual(applySelection(dashboard, selected, state), selected);
  assert.equal(selected.values.price, "5");
  assert.deepEqual(
    readSelection({ ...dashboard, permissions: undefined }, selected),
    { version: 1, filters: {}, dates: {}, drills: {} },
  );
  assert.deepEqual(
    applySelection(dashboard, selected, {
      version: 1,
      filters: { market: "EU" },
    }).drills,
    undefined,
  );
});
