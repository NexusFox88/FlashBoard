import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("legend visibility is local, preserves complete exports and survives filter/credential refresh without stale data", async () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://renderer.test",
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
  const originalCreate = URL.createObjectURL,
    originalRevoke = URL.revokeObjectURL;
  let exported;
  URL.createObjectURL = (blob) => {
    exported = blob;
    return "blob:fixture";
  };
  URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = function () {};
  const { createRoot } = await import("react-dom/client");
  const { DashboardView } = await import("../packages/react/dist/index.js");
  const root = createRoot(document.getElementById("root"));
  const data = {
    columns: ["category", "a", "b"],
    rows: [
      { category: "Jan", a: 10000, b: 1 },
      { category: "Feb", a: 20000, b: 2 },
    ],
    rowCount: 2,
    truncated: false,
  };
  const chart = {
    id: "c",
    title: "Comparison",
    type: "line",
    x: "category",
    series: [
      { field: "a", label: "Revenue" },
      { field: "b", label: "Margin" },
    ],
    query: { datasetId: "source" },
  };
  const dashboard = {
    id: "d",
    title: "Analytics",
    createdAt: "",
    updatedAt: "",
    filters: [{ field: "category", label: "Category", type: "text" }],
    charts: [chart],
  };
  const calls = [];
  let hold = false,
    resolvePending;
  const client = {
    queryChart: async (...args) => {
      calls.push(args);
      if (hold)
        return new Promise((r) => {
          resolvePending = r;
        });
      return data;
    },
  };
  const render = async (d = dashboard, c = client) =>
    React.act(async () =>
      root.render(
        React.createElement(DashboardView, { dashboard: d, client: c }),
      ),
    );
  const button = (text) =>
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent.trim().startsWith(text),
    );
  const click = async (text) => React.act(async () => button(text).click());
  const plotSeries = () =>
    [...document.querySelectorAll("[data-series]")].map((n) =>
      n.getAttribute("data-series"),
    );
  try {
    await render();
    assert.deepEqual(plotSeries(), ["a", "b"]);
    const originalColor = document
      .querySelector('[data-series="b"] circle')
      .getAttribute("fill");
    const originalY = document
      .querySelector('[data-series="b"] circle')
      .getAttribute("cy");
    await click("Revenue");
    assert.equal(button("Revenue").getAttribute("aria-pressed"), "false");
    assert.deepEqual(plotSeries(), ["b"]);
    assert.equal(
      document.querySelector('[data-series="b"] circle').getAttribute("fill"),
      originalColor,
    );
    assert.notEqual(
      document.querySelector('[data-series="b"] circle').getAttribute("cy"),
      originalY,
    );
    assert.equal(calls.length, 1, "visibility does not execute another query");
    await click("View data");
    assert.ok(document.querySelector("table").textContent.includes("20000"));
    await click("Download CSV");
    assert.match(await exported.text(), /"category","a","b"/);
    assert.match(await exported.text(), /"Feb","20000","2"/);
    await click("Margin");
    assert.equal(document.querySelector(".fb-plot"), null);
    assert.match(document.body.textContent, /All series are hidden/);
    assert.equal(document.querySelectorAll(".fb-legend button").length, 2);
    await click("Show all series");
    assert.deepEqual(plotSeries(), ["a", "b"]);
    await click("Revenue");
    hold = true;
    await React.act(async () => {
      const input = document.querySelector("input");
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      ).set.call(input, "Jan");
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.equal(calls.length, 2);
    assert.equal(
      document.querySelector("table"),
      null,
      "old data is not shown during a new filter query",
    );
    await React.act(async () =>
      resolvePending({ ...data, rows: [data.rows[0]], rowCount: 1 }),
    );
    assert.deepEqual(plotSeries(), ["b"]);
    assert.equal(button("Revenue").getAttribute("aria-pressed"), "false");
    hold = false;
    const renewed = {
      queryChart: async (...args) => {
        calls.push(args);
        return {
          ...data,
          rows: [{ category: "Jan", a: 50, b: 3 }],
          rowCount: 1,
        };
      },
    };
    await render(dashboard, renewed);
    assert.deepEqual(plotSeries(), ["b"]);
    assert.ok(document.querySelector("table").textContent.includes("50"));
    assert.ok(!document.querySelector("table").textContent.includes("10000"));
    await render(
      { ...dashboard, charts: [{ ...chart, type: "bar" }] },
      renewed,
    );
    assert.deepEqual(
      plotSeries(),
      ["a", "b"],
      "a changed definition resets visibility",
    );
    await click("Revenue");
    assert.deepEqual(plotSeries(), ["b"]);
    await render(
      {
        ...dashboard,
        charts: [
          {
            ...chart,
            type: "bar",
            series: [
              { field: "a", label: "Revenue" },
              { field: "b", label: "New margin" },
            ],
          },
        ],
      },
      renewed,
    );
    assert.deepEqual(plotSeries(), ["a", "b"]);
    assert.equal(button("New margin").getAttribute("aria-pressed"), "true");
    const beforeSwitch = calls.length;
    await render({ ...dashboard, id: "different-dashboard" }, renewed);
    assert.equal(calls.length, beforeSwitch + 1);
    assert.deepEqual(calls.at(-1)[2], []);
    assert.equal(document.querySelector("input").value, "");
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    for (const [key, value] of saved)
      value
        ? Object.defineProperty(globalThis, key, value)
        : delete globalThis[key];
  }
});
