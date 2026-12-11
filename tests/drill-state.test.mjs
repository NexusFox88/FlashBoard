import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("drill state is atomic, handles record-like IDs, rejects late source rows and preserves renewal", async () => {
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
  let hold = false,
    pending;
  const calls = [],
    changes = [];
  const dashboard = {
    id: "drill",
    title: "Explore",
    createdAt: "",
    updatedAt: "",
    filters: [
      {
        field: "__proto__",
        label: "Market",
        type: "text",
        targets: [{ chartId: "constructor", field: "country" }],
      },
    ],
    charts: [
      {
        id: "constructor",
        title: "Revenue",
        type: "bar",
        x: "country",
        y: "total",
        query: {
          datasetId: "source",
          dimensions: ["country"],
          metrics: [{ op: "sum", field: "amount", as: "total" }],
        },
        drilldown: {
          dimensions: ["industry"],
          details: {
            columns: ["id", "amount"],
            orderBy: [{ field: "id", direction: "asc" }],
            limit: 1,
          },
        },
      },
    ],
  };
  const result = (columns, rows) => ({
    columns,
    rows,
    rowCount: rows.length,
    truncated: false,
  });
  const client = {
    queryChart: async (d, id, filters, options) => {
      calls.push({ d, id, filters, options });
      if (options.drill?.details) {
        if (hold)
          return new Promise((resolve) => {
            pending = resolve;
          });
        return result(["id", "amount"], [{ id: 1, amount: 10 }]);
      }
      return options.drill?.values.length
        ? result(["industry", "total"], [{ industry: "Retail", total: 10 }])
        : result(["country", "total"], [{ country: "US", total: 10 }]);
    },
  };
  const onDrillChange = (value) => changes.push(value);
  const render = (d = dashboard, c = client) =>
    React.act(async () =>
      root.render(
        React.createElement(DashboardView, {
          dashboard: d,
          client: c,
          onDrillChange,
        }),
      ),
    );
  const click = (text) =>
    React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === text)
        .click(),
    );
  const point = () =>
    React.act(async () =>
      document
        .querySelector(".fb-point")
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })),
    );
  try {
    await render();
    assert.equal(calls.at(-1).options.drill, undefined);
    assert.deepEqual(changes.at(-1), {});
    await point();
    assert.deepEqual(calls.at(-1).options.drill, { values: ["US"] });
    assert.deepEqual(Object.keys(changes.at(-1)), ["constructor"]);
    assert.equal(document.querySelector("input").value, "");
    hold = true;
    await click("Source rows");
    hold = false;
    assert.ok(pending);
    await click("← Undo");
    assert.deepEqual(calls.at(-1).options.drill, { values: ["US"] });
    await React.act(async () =>
      pending(result(["id", "amount"], [{ id: 999, amount: 999 }])),
    );
    assert.ok(!document.body.textContent.includes("999"));
    await click("Redo →");
    assert.deepEqual(calls.at(-1).options.drill, {
      values: ["US"],
      details: true,
    });
    const count = changes.length;
    await render(dashboard, { ...client });
    assert.equal(changes.length, count);
    assert.deepEqual(calls.at(-1).options.drill, {
      values: ["US"],
      details: true,
    });
    await click("Reset all");
    assert.equal(calls.at(-1).options.drill, undefined);
    await click("← Undo");
    assert.deepEqual(calls.at(-1).options.drill, {
      values: ["US"],
      details: true,
    });
    const changed = {
      ...dashboard,
      charts: [
        {
          ...dashboard.charts[0],
          drilldown: { ...dashboard.charts[0].drilldown, dimensions: [] },
        },
      ],
    };
    await render(changed);
    assert.equal(calls.at(-1).options.drill, undefined);
    await render(dashboard);
    assert.equal(
      calls.at(-1).options.drill,
      undefined,
      "returning cannot resurrect a previous drill",
    );
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, d] of saved) {
      if (d) Object.defineProperty(globalThis, key, d);
      else delete globalThis[key];
    }
  }
});
