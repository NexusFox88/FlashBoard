import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("React date selection callbacks preserve renewal, reset on dashboard changes and ignore late results", async () => {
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
  const changes = [],
    calls = [];
  const range = { kind: "absolute", start: "2026-03-08", end: "2026-03-09" };
  const dashboard = {
    id: "d",
    title: "Date controls",
    createdAt: "",
    updatedAt: "",
    dateFilters: [
      {
        id: "period",
        label: "Period",
        targets: [{ chartId: "c", field: "day", type: "date" }],
        defaultRange: range,
      },
    ],
    charts: [
      {
        id: "c",
        title: "Value",
        type: "metric",
        query: {
          datasetId: "source",
          metrics: [{ op: "sum", field: "amount", as: "total" }],
        },
      },
    ],
  };
  const result = (value) => ({
    columns: ["total"],
    rows: [{ total: value }],
    rowCount: 1,
    truncated: false,
  });
  let hold = false,
    pending;
  const client = {
    queryChart: async (...args) => {
      calls.push(args);
      if (hold)
        return new Promise((resolve) => {
          pending = resolve;
        });
      return result(args[3].dateFilters.period === null ? 9 : 2);
    },
  };
  const onDateFilterChange = (values) => changes.push(values);
  const render = (d = dashboard, c = client) =>
    React.act(async () =>
      root.render(
        React.createElement(DashboardView, {
          dashboard: d,
          client: c,
          onDateFilterChange,
        }),
      ),
    );
  const select = async (value) =>
    React.act(async () => {
      const node = document.querySelector("select");
      node.value = value;
      node.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
  const click = async (text) =>
    React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === text)
        .click(),
    );
  try {
    await render();
    assert.ok(
      !document.body.textContent.includes("Last 24 hours"),
      "date-only targets have no elapsed-hour preset",
    );
    assert.deepEqual(changes.at(-1), { period: range });
    assert.equal(calls.length, 1);
    await select("preset:0");
    assert.equal(calls.length, 1, "draft does not query");
    hold = true;
    await click("Apply dates");
    assert.ok(pending);
    hold = false;
    await select("all");
    await click("Apply dates");
    assert.deepEqual(changes.at(-1), { period: null });
    await React.act(async () => pending(result(777)));
    assert.ok(!document.body.textContent.includes("777"));
    assert.equal(document.querySelector(".fb-metric").textContent, "9");
    await render(dashboard, { ...client });
    assert.equal(
      calls.at(-1)[3].dateFilters.period,
      null,
      "renewal preserves cleared selection",
    );
    await click("Reset dates");
    assert.deepEqual(changes.at(-1), { period: range });
    await select("all");
    await click("Apply dates");
    await render({ ...dashboard, id: "other" });
    assert.deepEqual(
      changes.at(-1),
      { period: range },
      "new dashboard starts from its own defaults",
    );
    const relative = { kind: "relative", unit: "month", count: 2 };
    await render({
      ...dashboard,
      dateFilters: [
        { ...dashboard.dateFilters[0], defaultRange: relative, presets: [] },
      ],
    });
    await select("all");
    await click("Apply dates");
    assert.deepEqual(changes.at(-1), { period: null });
    await select("saved");
    await click("Apply dates");
    assert.deepEqual(
      changes.at(-1),
      { period: relative },
      "saved relative default survives clearing",
    );
    for (const defaultRange of [
      { kind: "current", unit: "month" },
      { kind: "rolling", unit: "hour", count: 12 },
      {
        kind: "instant",
        start: "2026-03-08T05:00:00Z",
        end: "2026-03-08T07:00:00.123Z",
      },
    ]) {
      await render({
        ...dashboard,
        dateFilters: [
          {
            ...dashboard.dateFilters[0],
            targets: [{ chartId: "c", field: "day", type: "timestamp" }],
            defaultRange,
            presets: [],
          },
        ],
      });
      await select("all");
      await click("Apply dates");
      await select("saved");
      await click("Apply dates");
      assert.deepEqual(changes.at(-1), { period: defaultRange });
    }
    const comparisonDashboard = {
      ...dashboard,
      dateFilters: [
        {
          ...dashboard.dateFilters[0],
          comparison: { baseline: "previous_period" },
        },
      ],
      charts: [
        {
          ...dashboard.charts[0],
          query: {
            ...dashboard.charts[0].query,
            comparison: {
              range: { field: "day", type: "date", range },
              baseline: "previous_period",
            },
          },
        },
      ],
    };
    await render(comparisonDashboard);
    assert.equal(document.querySelector('option[value="all"]'), null);
    const chooseBaseline = () =>
      React.act(async () => {
        const node = document.querySelector(
          'select[aria-label="Period compare with"]',
        );
        node.value = "previous_year";
        node.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      });
    const before = calls.length;
    await chooseBaseline();
    assert.equal(calls.length, before, "baseline draft does not query");
    hold = true;
    await click("Apply dates");
    assert.equal(changes.at(-1).period.baseline, "previous_year");
    hold = false;
    await click("Reset dates");
    assert.equal(changes.at(-1).period.baseline, "previous_period");
    await React.act(async () => pending(result(888)));
    assert.ok(
      !document.body.textContent.includes("888"),
      "late comparison result is discarded",
    );
    await chooseBaseline();
    await click("Apply dates");
    await render(comparisonDashboard, { ...client });
    assert.equal(
      calls.at(-1)[3].dateFilters.period.baseline,
      "previous_year",
      "renewal preserves comparison selection",
    );
    await render({ ...comparisonDashboard, id: "next-comparison" });
    assert.equal(changes.at(-1).period.baseline, "previous_period");
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
  }
});
