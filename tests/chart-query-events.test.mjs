import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("chart notifications correlate requests and ignore superseded and unmounted query results", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://host.test" });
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
  const events = [],
    requests = [];
  const client = {
    queryChart: (dashboard, chart, filters, options) =>
      new Promise((resolve, reject) =>
        requests.push({ resolve, reject, signal: options.signal }),
      ),
  };
  const dashboard = {
    id: "d",
    title: "Fixture",
    charts: [
      {
        id: "c",
        title: "Value",
        type: "metric",
        y: "total",
        query: { datasetId: "source" },
      },
    ],
    filters: [{ field: "country", label: "Country", type: "text" }],
  };
  const render = (callback) =>
    React.act(async () =>
      root.render(
        React.createElement(DashboardView, {
          dashboard,
          client,
          onQueryStatus: callback,
        }),
      ),
    );
  const result = {
    columns: ["total"],
    rows: [{ total: 7 }],
    rowCount: 1,
    truncated: false,
  };
  const change = (value) =>
    React.act(async () => {
      const input = document.querySelector("input");
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      ).set.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  try {
    await render((e) => events.push(e));
    const old = events[0].requestId;
    await change("US");
    assert.equal(requests[0].signal.aborted, true);
    await React.act(async () => requests[0].resolve(result));
    assert.equal(events.filter((e) => e.requestId === old).length, 1);
    await React.act(async () => requests[1].resolve(result));
    assert.deepEqual(
      events.map((e) => e.status),
      ["loading", "loading", "success"],
    );
    assert.equal(events[1].requestId, events[2].requestId);
    await render((e) => events.push(e));
    assert.equal(
      requests.length,
      2,
      "callback replacement does not query again",
    );
    await change("CN");
    await React.act(async () =>
      requests[2].reject(new Error("private source error")),
    );
    assert.equal(events.at(-1).status, "error");
    assert(!JSON.stringify(events).includes("private"));
    assert(!JSON.stringify(events).includes("rows"));
    await React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent.includes("Retry"))
        .click(),
    );
    await React.act(async () => requests[3].resolve(result));
    assert.equal(events.at(-1).status, "success");
    await change("GB");
    const count = events.length;
    await React.act(async () => root.unmount());
    await React.act(async () => requests[4].resolve(result));
    assert.equal(events.length, count);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
