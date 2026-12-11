import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("mapped clicks preserve logical callbacks, isolate requests, drop stale results and reset changed bindings", async () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "https://renderer.test",
  });
  const saved = new Map();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const { createRoot } = await import("react-dom/client");
  const { DashboardView } = await import("../packages/react/dist/index.js");
  const root = createRoot(document.getElementById("root"));
  const calls = [],
    changes = [];
  let pending,
    hold = false;
  const dashboard = {
    id: "d",
    title: "Mapped",
    createdAt: "",
    updatedAt: "",
    filters: [
      {
        field: "market",
        label: "Market",
        type: "text",
        targets: [
          { chartId: "a", field: "country" },
          { chartId: "b", field: "region" },
        ],
      },
    ],
    charts: [
      {
        id: "a",
        title: "A",
        type: "bar",
        x: "country",
        y: "total",
        query: {
          datasetId: "source",
          dimensions: ["country"],
          metrics: [{ op: "sum", field: "amount", as: "total" }],
        },
      },
      ...["b", "c"].map((id) => ({
        id,
        title: id,
        type: "metric",
        query: {
          datasetId: id,
          metrics: [{ op: "sum", field: "amount", as: "total" }],
        },
      })),
    ],
  };
  const result = (value) => ({
    columns: ["total"],
    rows: [{ total: value }],
    rowCount: 1,
    truncated: false,
  });
  const client = {
    queryChart: async (d, c, filters) => {
      calls.push({ d, c, filters });
      if (c === "a")
        return {
          columns: ["country", "total"],
          rows: [
            { country: "US", total: 10 },
            { country: "CN", total: 20 },
          ],
          rowCount: 2,
          truncated: false,
        };
      if (c === "b" && hold)
        return new Promise((resolve) => {
          pending = resolve;
        });
      return result(filters.length ? 100 : 300);
    },
  };
  const onFilterChange = (filters) => changes.push(filters);
  const render = (d = dashboard, c = client) =>
    React.act(async () =>
      root.render(
        React.createElement(DashboardView, {
          dashboard: d,
          client: c,
          onFilterChange,
        }),
      ),
    );
  const clickUS = () =>
    React.act(async () =>
      document
        .querySelector('.fb-point[aria-label*="US"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })),
    );
  try {
    await render();
    assert.equal(calls.length, 3);
    hold = true;
    await clickUS();
    hold = false;
    assert.ok(pending);
    assert.deepEqual(changes.at(-1), [
      { field: "market", op: "eq", value: "US" },
    ]);
    assert.equal(calls.filter((c) => c.c === "c").length, 1);
    assert.equal(
      calls.filter((c) => c.c === "b").at(-1).filters[0].field,
      "market",
    );
    await React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === "← Undo")
        .click(),
    );
    assert.deepEqual(
      changes.at(-1),
      [],
      "undo restores the previous effective selection",
    );
    await React.act(async () => pending(result(999)));
    assert.ok(!document.body.textContent.includes("999"));
    await clickUS();
    const changeCount = changes.length;
    await render(
      { ...dashboard, filters: structuredClone(dashboard.filters) },
      { ...client },
    );
    assert.equal(document.querySelector("input").value, "US");
    assert.equal(
      changes.length,
      changeCount,
      "renewal does not notify an unchanged selection",
    );
    assert.deepEqual(calls.filter((c) => c.c === "b").at(-1).filters, [
      { field: "market", op: "eq", value: "US" },
    ]);
    await render({
      ...dashboard,
      filters: [
        {
          ...dashboard.filters[0],
          targets: [{ chartId: "a", field: "country" }],
        },
      ],
    });
    assert.equal(document.querySelector("input").value, "");
    assert.deepEqual(changes.at(-1), []);
    await clickUS();
    await render({ ...dashboard, id: "different" });
    assert.equal(document.querySelector("input").value, "");
    assert.deepEqual(changes.at(-1), []);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
