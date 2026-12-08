import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { Plot } from "../packages/react/dist/plot.js";
const chart = {
  id: "c",
  title: "Comparison",
  type: "line",
  x: "category",
  series: [
    { field: "a", label: "Revenue", color: "#087f74" },
    { field: "b", label: "Margin" },
  ],
  query: { datasetId: "d" },
};
const data = {
  columns: ["category", "a", "b"],
  rows: [
    { category: "Jan", a: 10, b: -5 },
    { category: "Feb", a: null, b: "0" },
    { category: "Mar", a: "30.25", b: "" },
    { category: "Apr", a: 40, b: false },
  ],
  rowCount: 4,
  truncated: false,
};
function markup(c = chart, d = data) {
  return renderToStaticMarkup(
    React.createElement(Plot, { chart: c, data: d, onSelect() {} }),
  );
}
test("series plots retain row positions, break null gaps, share axes and label exact values", () => {
  const dom = new JSDOM(markup());
  try {
    const doc = dom.window.document;
    assert.equal(doc.querySelectorAll(".fb-legend li").length, 2);
    assert.equal(doc.querySelectorAll('[data-series="a"] .fb-point').length, 3);
    assert.equal(doc.querySelectorAll('[data-series="b"] .fb-point').length, 2);
    const segment = doc.querySelector('[data-series="a"] polyline');
    assert.equal(segment.getAttribute("points").split(" ").length, 2);
    assert.ok(segment.getAttribute("points").startsWith("366.25,"));
    assert.ok(
      doc
        .querySelector('[data-series="b"] polyline')
        .getAttribute("stroke-dasharray"),
    );
    assert.ok(doc.body.textContent.includes("30.25"));
    assert.ok(doc.body.textContent.includes("Missing or non-numeric"));
    const bars = new JSDOM(markup({ ...chart, type: "bar" }));
    const a = bars.window.document.querySelector('[data-series="a"] rect');
    const b = bars.window.document.querySelector('[data-series="b"] rect');
    assert.ok(
      Number(a.getAttribute("x")) + Number(a.getAttribute("width")) <
        Number(b.getAttribute("x")),
    );
    bars.window.close();
    assert.ok(
      !markup(chart, {
        ...data,
        rows: [{ category: "Extreme", a: -1e308, b: 1e308 }],
      }).match(/NaN|Infinity/),
    );
    assert.ok(
      markup(chart, {
        ...data,
        rows: [{ category: "Empty", a: null, b: false }],
      }).includes("No numeric values"),
    );
  } finally {
    dom.window.close();
  }
});
test("keyboard series selection inspects the same category without changing indicator identity", async () => {
  const dom = new JSDOM('<div id="root"></div>');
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
  const root = createRoot(document.getElementById("root"));
  const calls = [];
  try {
    await React.act(async () =>
      root.render(
        React.createElement(Plot, {
          chart,
          data,
          onSelect: (...args) => calls.push(args),
        }),
      ),
    );
    const point = document.querySelector('[data-series="b"] .fb-point');
    await React.act(async () =>
      point.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
        }),
      ),
    );
    assert.deepEqual(calls, [["category", "Jan"]]);
    assert.match(point.getAttribute("aria-label"), /Margin, Jan: -5/);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, value] of saved)
      value
        ? Object.defineProperty(globalThis, key, value)
        : delete globalThis[key];
  }
});
