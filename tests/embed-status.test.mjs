import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("embed lifecycle callbacks follow current credentials, redact failures and forward filters", async () => {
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
  const originalFetch = globalThis.fetch;
  const pending = [];
  globalThis.fetch = async () =>
    new Promise((resolve) => pending.push(resolve));
  const { createRoot } = await import("react-dom/client");
  const { EmbeddedDashboard } = await import("../packages/react/dist/index.js");
  const root = createRoot(document.getElementById("root"));
  const events = [],
    filters = [];
  const onStatusChange = (event) => events.push(event);
  const onFilterChange = (event) => filters.push(event);
  const render = (token, callback = onStatusChange, refreshKey) =>
    React.act(async () =>
      root.render(
        React.createElement(EmbeddedDashboard, {
          dashboardId: "d",
          baseUrl: "https://service.test",
          token,
          refreshKey,
          onStatusChange: callback,
          onFilterChange,
        }),
      ),
    );
  const dashboard = {
    id: "d",
    title: "Fixture",
    charts: [],
    filters: [{ field: "country", label: "Country", type: "text" }],
    createdAt: "",
    updatedAt: "",
  };
  const resolve = (index, body, status = 200) =>
    React.act(async () =>
      pending[index](new Response(JSON.stringify(body), { status })),
    );
  try {
    await render("first-secret");
    assert.deepEqual(events, [{ status: "loading", dashboardId: "d" }]);
    await render("second-secret");
    await resolve(0, dashboard);
    assert.equal(events.length, 2, "stale success does not notify the host");
    await resolve(1, dashboard);
    assert.equal(events.at(-1).status, "loaded");
    assert.deepEqual(filters.at(-1), []);
    const input = document.querySelector("input");
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      ).set.call(input, "US");
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.deepEqual(filters.at(-1), [
      { field: "country", op: "eq", value: "US" },
    ]);
    const replacementEvents = [];
    await render("second-secret", (e) => replacementEvents.push(e));
    assert.equal(pending.length, 2, "changing callback does not reload data");
    await render("denied-secret", (e) => replacementEvents.push(e));
    await resolve(
      2,
      { error: { code: "FORBIDDEN", message: "private diagnostic" } },
      403,
    );
    assert.deepEqual(replacementEvents.at(-1), {
      status: "error",
      dashboardId: "d",
      httpStatus: 403,
      accessDenied: true,
    });
    assert(
      !JSON.stringify([...events, ...replacementEvents]).includes("secret"),
    );
    assert(!JSON.stringify(replacementEvents).includes("private diagnostic"));
    await render("restored-secret");
    await resolve(3, dashboard);
    assert.equal(events.at(-1).status, "loaded");
    assert.equal(
      document.querySelector("input").value,
      "US",
      "renewal preserves filters",
    );
    await render("restored-secret", onStatusChange, "new-channel");
    assert.equal(events.at(-1).status, "loading");
    assert.equal(
      pending.length,
      5,
      "same token with a new channel revalidates",
    );
    await resolve(4, dashboard);
    assert.equal(events.at(-1).status, "loaded");
    assert.equal(document.querySelector("input").value, "US");
    await render("pending-secret");
    const count = events.length;
    await React.act(async () => root.unmount());
    await resolve(5, dashboard);
    assert.equal(
      events.length,
      count,
      "unmounted request cannot emit completion",
    );
  } finally {
    await React.act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
