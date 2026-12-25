import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { useExplanation } from "@flash_board/react";

import { useAnalyticsQuery } from "@flash_board/react/hooks";

async function hostRoot(t) {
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
  return createRoot(document.getElementById("root"));
}

test("G06 explanation follows one request, cancels on identity changes and ignores late results", async (t) => {
  const root = await hostRoot(t);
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

test("G13 switching viewer hides rows synchronously even when a transport ignores cancellation", async (t) => {
  const root = await hostRoot(t);
  const requests = [];
  function viewer() {
    return {
      queryAnalytics(id, query, { signal }) {
        return new Promise((resolve) =>
          requests.push({
            signal,
            resolve: (revenue) => resolve({ rows: [{ revenue }] }),
          }),
        );
      },
    };
  }
  const renders = [];
  function Host({ client, country }) {
    const { data } = useAnalyticsQuery({
      client,
      dashboardId: "dashboard",
      query: {
        viewId: "sales",
        metrics: ["revenue"],
        filters: country
          ? [{ field: "country", op: "eq", value: country }]
          : [],
      },
    });
    renders.push(data?.rows[0].revenue);
    return null;
  }
  const render = (client, country) =>
    React.act(async () =>
      root.render(React.createElement(Host, { client, country })),
    );
  const alpha = viewer();
  await render(alpha);
  await React.act(async () => requests[0].resolve(5400));
  assert.equal(renders.at(-1), 5400);
  const before = renders.length;
  await render(alpha, "US");
  await render(viewer());
  assert.ok(renders.slice(before).every((value) => value === undefined));
  assert.equal(requests[1].signal.aborted, true);
  await React.act(async () => requests[2].resolve(99700));
  await React.act(async () => requests[1].resolve(3000));
  assert.equal(renders.at(-1), 99700);
  assert.equal(renders.includes(3000), false);
  await React.act(async () => root.unmount());
});
