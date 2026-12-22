import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { privateBookmarks } from "../examples/bookmarks/store.mjs";
import { viewerDashboard } from "../apps/server/src/viewer-permissions.js";
import { restoreSelection } from "../packages/react/src/controlled-state.js";
import type { Dashboard } from "@flash_board/schema";

const dashboard: Dashboard = {
  id: "orders",
  createdAt: "",
  updatedAt: "",
  title: "Orders",
  filters: [{ field: "country", label: "Country", type: "text" }],
  charts: [
    {
      id: "orders",
      title: "Orders",
      type: "table",
      query: { datasetId: "sales", dimensions: ["id", "country"] },
    },
  ],
};
const grant = {
  permissions: { details: true, filters: true, stateControls: ["country"] },
};
const scoped = viewerDashboard(dashboard, grant);
const saved = {
  version: 1,
  dashboardId: "orders",
  fingerprint: scoped.bookmarkFingerprint,
  state: { version: 1, filters: { country: "US" }, dates: {}, drills: {} },
};

test("G05 private references bind login, tenant and dashboard and reject extra content", () => {
  const db = new Database(":memory:");
  try {
    const store = privateBookmarks(db);
    const actor = { tenantId: "alpha", userId: "42" };
    const ref = store.save(actor, "orders", saved);
    assert.match(ref, /^[a-f0-9-]{36}$/);
    assert.deepEqual(store.load(actor, "orders", ref), saved);
    for (const other of [
      null,
      { ...actor, userId: "43" },
      { ...actor, tenantId: "beta" },
    ])
      assert.equal(store.load(other, "orders", ref), null);
    assert.equal(store.load(actor, "other", ref), null);
    assert.throws(() => store.save(null, "orders", saved));
    assert.throws(() => store.save(actor, "different", saved));
    for (const key of ["token", "identity", "sql", "rowFilters", "rows"]) {
      assert.throws(() =>
        store.save(actor, "orders", { ...saved, [key]: "private" }),
      );
      assert.throws(() =>
        store.save(actor, "orders", {
          ...saved,
          state: { ...saved.state, [key]: "private" },
        }),
      );
    }
  } finally {
    db.close();
  }
});
test("G05 reject lost controls, altered paths, reduced grants or incomplete state before rendering", () => {
  assert.deepEqual(restoreSelection(scoped, saved), {
    values: { country: "US" },
    dates: {},
  });
  assert.equal(
    viewerDashboard({ ...dashboard, title: "New title" }, grant)
      .bookmarkFingerprint,
    saved.fingerprint,
  );
  for (const next of [
    viewerDashboard({ ...dashboard, filters: [] }, grant),
    viewerDashboard(dashboard, { permissions: { details: true } }),
    viewerDashboard(
      {
        ...dashboard,
        charts: [
          {
            ...dashboard.charts[0],
            query: { datasetId: "other", dimensions: ["id"] },
          },
        ],
      },
      grant,
    ),
  ])
    assert.throws(
      () => restoreSelection(next, saved),
      /fingerprint|permissions/,
    );
  for (const payload of [
    { ...saved, dashboardId: "other" },
    { ...saved, version: 2 },
    { ...saved, state: { ...saved.state, filters: {} } },
  ])
    assert.throws(() => restoreSelection(scoped, payload));
});

test("G05 changing the second drill stage invalidates a saved position", () => {
  const visible = {
    permissions: { ...grant.permissions, drill: true, statePaths: true },
  };
  const make = (next: string) =>
    viewerDashboard(
      {
        ...dashboard,
        charts: [
          {
            id: "grouped",
            title: "Sales",
            type: "bar",
            x: "country",
            y: "total",
            query: {
              datasetId: "sales",
              dimensions: ["country"],
              metrics: [{ op: "sum", field: "amount", as: "total" }],
            },
            drilldown: { dimensions: [next] },
          },
        ],
      },
      visible,
    );
  const original = make("region");
  const input = {
    ...saved,
    fingerprint: original.bookmarkFingerprint,
    state: { ...saved.state, drills: { grouped: { values: ["US"] } } },
  };
  assert.deepEqual(
    restoreSelection(original, input).drills,
    input.state.drills,
  );
  assert.throws(
    () => restoreSelection(make("city"), input),
    /bookmark.fingerprint/,
  );
});
