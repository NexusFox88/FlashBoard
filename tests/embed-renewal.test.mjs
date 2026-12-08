import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

test("credential renewal preserves filters/details, gates old data, and discards late queries", async () => {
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
  const previousFetch = globalThis.fetch;
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { EmbeddedDashboard } = await import("../packages/react/dist/index.js");
  const { act } = React;
  const root = createRoot(document.getElementById("root"));
  const requests = [];
  let holdRead, holdQuery;
  let pendingRead, pendingQuery;
  const dashboard = (id) => ({
    id,
    title: "Renewal",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [
      {
        id: "total",
        title: "Total",
        type: "metric",
        y: "total",
        query: {
          datasetId: "dataset",
          metrics: [{ field: "revenue", op: "sum", as: "total" }],
        },
      },
    ],
  });
  const response = (value, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const queryResponse = (value) =>
    response({
      columns: ["total"],
      rows: [{ total: value }],
      rowCount: 1,
      truncated: false,
    });
  globalThis.fetch = async (url, options) => {
    const token = new Headers(options.headers).get("Authorization");
    const id = String(url).split("/dashboards/")[1].split("/")[0];
    if (String(url).endsWith("/read")) {
      if (token === "Bearer invalid")
        return response(
          { error: { code: "TOKEN_INVALID", message: "Invalid session" } },
          401,
        );
      if (holdRead) {
        holdRead = false;
        return new Promise((resolve) => {
          pendingRead = () => resolve(response(dashboard(id)));
        });
      }
      return response(dashboard(id));
    }
    const filters = JSON.parse(options.body).filters;
    requests.push({ token, filters });
    if (holdQuery) {
      holdQuery = false;
      return new Promise((resolve) => {
        pendingQuery = () => resolve(queryResponse(123456));
      });
    }
    return queryResponse(
      token === "Bearer renewed" ? 700 : filters?.length ? 3000 : 5400,
    );
  };
  const render = (token, dashboardId = "dashboard") =>
    act(async () => {
      root.render(
        React.createElement(EmbeddedDashboard, {
          dashboardId,
          baseUrl: "http://renderer.test",
          token,
        }),
      );
    });
  const input = () => document.querySelector('input[aria-label="Country"]');
  const metric = () => document.querySelector(".fb-metric");
  const visible = (el) => !!el && !el.closest("[hidden]");
  const type = async (value) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      ).set.call(input(), value);
      input().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  try {
    await render("initial");
    assert.equal(metric().textContent, "5,400");
    await type("US");
    assert.equal(metric().textContent, "3,000");
    const originalInput = input();
    await act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent.includes("View data"))
        .click(),
    );
    assert.ok(visible(document.querySelector(".fb-detail")));
    holdQuery = true;
    await type("CN");
    assert.ok(pendingQuery);
    assert.equal(metric(), null);
    holdRead = true;
    await render("renewed");
    assert.ok(pendingRead);
    assert.equal(visible(input()), false);
    await act(async () => pendingRead());
    assert.equal(input(), originalInput);
    assert.equal(input().value, "CN");
    assert.equal(metric().textContent, "700");
    assert.ok(visible(document.querySelector(".fb-detail")));
    assert.deepEqual(requests.at(-1), {
      token: "Bearer renewed",
      filters: [{ field: "country", op: "eq", value: "CN" }],
    });
    await act(async () => pendingQuery());
    assert.equal(
      metric().textContent,
      "700",
      "late old-credential result must not replace renewed data",
    );
    await render("invalid");
    assert.match(
      document.querySelector('[role="alert"]').textContent,
      /Invalid session/,
    );
    assert.equal(visible(metric()), false);
    await render("renewed");
    assert.equal(input().value, "CN");
    assert.ok(visible(metric()));
    await render("renewed", "other-dashboard");
    assert.equal(input().value, "");
    assert.notEqual(input(), originalInput);
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = previousFetch;
    dom.window.close();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
