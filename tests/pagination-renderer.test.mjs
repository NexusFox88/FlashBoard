import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
test("table pages reset on filters and credentials, discard late results and recover from an empty last page", async () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://renderer.test",
  });
  const descriptors = new Map();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { DashboardView } = await import("../packages/react/dist/index.js");
  const { act } = React;
  const root = createRoot(document.getElementById("root"));
  const calls = [];
  let held;
  const data = (name, truncated = false) => ({
    columns: ["name"],
    rows: name ? [{ name }] : [],
    rowCount: name ? 1 : 0,
    truncated,
  });
  const client = {
    queryChart: async (_d, _c, filters, { page }) => {
      calls.push({ filters, page });
      if (page === 1 && !filters.length)
        return new Promise((r) => {
          held = r;
        });
      return data(
        filters.length ? "filtered" : page === 2 ? null : "first",
        page !== 2,
      );
    },
  };
  const dashboard = {
    id: "d",
    title: "Records",
    createdAt: "",
    updatedAt: "",
    filters: [{ field: "name", label: "Name", type: "text" }],
    charts: [
      {
        id: "c",
        title: "Rows",
        type: "table",
        query: {
          datasetId: "ds",
          limit: 1,
          orderBy: [{ field: "name", direction: "asc" }],
        },
      },
    ],
  };
  const render = async (c = client) =>
    act(async () =>
      root.render(React.createElement(DashboardView, { dashboard, client: c })),
    );
  const button = (text) =>
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent.includes(text),
    );
  const click = async (text) => act(async () => button(text).click());
  try {
    await render();
    assert.equal(button("Previous").disabled, true);
    await click("Next");
    assert.equal(document.querySelector("table"), null);
    assert.equal(button("Next").disabled, true);
    await act(async () => {
      const input = document.querySelector("input");
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      ).set.call(input, "filter");
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.equal(calls.at(-1).page, 0);
    assert.ok(document.querySelector("table").textContent.includes("filtered"));
    await act(async () => held(data("stale", true)));
    assert.ok(!document.body.textContent.includes("stale"));
    await click("Clear filters");
    await click("Next");
    await act(async () => held(data("second", true)));
    assert.ok(document.body.textContent.includes("Page 2"));
    await click("Next");
    assert.ok(document.body.textContent.includes("No data"));
    assert.equal(button("Next").disabled, true);
    assert.equal(button("Previous").disabled, false);
    await click("Previous");
    await act(async () => held(data("second", false)));
    assert.equal(button("Next").disabled, true);
    await render({
      queryChart: async (...args) => {
        calls.push({ renewed: true, page: args[3].page });
        return data("new policy");
      },
    });
    assert.equal(calls.at(-1).page, 0);
    assert.ok(document.body.textContent.includes("new policy"));
    assert.ok(!document.body.textContent.includes("second"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
