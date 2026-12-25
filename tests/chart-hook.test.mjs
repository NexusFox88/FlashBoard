import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { useExplanation } from "@flash_board/react";

test("G06 explanation follows one request, cancels on identity changes and ignores late results", async (t) => {
  const dom = new JSDOM('<div id="root"></div>');
  const bindings = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  t.after(() => {
    dom.window.close();
    for (const key of Object.keys(bindings)) {
      if (before[key]) Object.defineProperty(globalThis, key, before[key]);
      else delete globalThis[key];
    }
  });
  Object.assign(globalThis, bindings);
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  const pending = [];
  function viewer() {
    return {
      queryChart(id, chartId, filters, options) {
        return new Promise((resolve, reject) =>
          pending.push({ options, resolve, reject }),
        );
      },
    };
  }
  let state;
  function Host({ client }) {
    state = useExplanation({
      client,
      dashboardId: "board",
      chartId: "revenue",
      filters: [{ field: "market", op: "eq", value: "US" }],
    });
    return React.createElement(
      "output",
      {},
      state.loading ? "loading" : (state.code ?? state.explanation?.name),
    );
  }
  const mount = (client) =>
    React.act(async () => root.render(React.createElement(Host, { client })));
  const a = viewer();
  await mount(a);
  await mount(a);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].options.explain, true);
  assert.equal(state.loading, true);
  await mount(viewer());
  assert.equal(pending[0].options.signal.aborted, true);
  await React.act(async () =>
    pending[1].reject(
      Object.assign(new Error("Denied"), { code: "VIEWER_OPERATION_DENIED" }),
    ),
  );
  assert.equal(state.code, "VIEWER_OPERATION_DENIED");
  assert.equal(state.data, undefined);
  await React.act(async () =>
    pending[0].resolve({ explanation: { name: "private" } }),
  );
  assert.equal(state.explanation, undefined);
  await React.act(async () => state.retry());
  await React.act(async () =>
    pending[2].resolve({ explanation: { name: "authorized" } }),
  );
  assert.equal(state.explanation.name, "authorized");
  await mount(viewer());
  assert.equal(state.explanation, undefined);
  await React.act(async () => root.unmount());
  assert.equal(pending[3].options.signal.aborted, true);
  await React.act(async () =>
    pending[3].resolve({ explanation: { name: "late" } }),
  );
  assert.equal(state.explanation, undefined);
});
