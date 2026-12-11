import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";

test("selection history coalesces edits, restores both controls atomically, branches and bounds memory", async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const saved = new Map();
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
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
  const { useSelectionHistory } = await import(
    "../packages/react/dist/selection-history.js"
  );
  const root = createRoot(document.getElementById("root"));
  let history;
  function Harness({ definition }) {
    history = useSelectionHistory(definition);
    return null;
  }
  const render = (definition = "one") =>
    React.act(async () =>
      root.render(React.createElement(Harness, { definition })),
    );
  const edit = (value, group) =>
    React.act(async () =>
      history.commit(
        (previous) => ({ ...previous, values: { market: value } }),
        `Market ${value}`,
        group,
      ),
    );
  const go = (index) => React.act(async () => history.go(index));
  try {
    await render();
    const initialDates = history.snapshot.dates;
    await edit("U", "input:market");
    await edit("US", "input:market");
    assert.equal(history.index, 1);
    assert.equal(
      history.entries.length,
      2,
      "typing one input produces one undo step",
    );
    assert.equal(
      history.snapshot.dates,
      initialDates,
      "dimension edits do not notify dates",
    );
    await React.act(async () => history.endGroup());
    const range = { kind: "absolute", start: "2026-03-01", end: "2026-04-01" };
    await React.act(async () =>
      history.commit(
        (previous) => ({ ...previous, dates: { period: range } }),
        "Reporting period updated",
      ),
    );
    assert.equal(history.index, 2);
    await edit("CN");
    await go(1);
    assert.deepEqual(history.snapshot, { values: { market: "US" }, dates: {} });
    await go(3);
    assert.deepEqual(history.snapshot, {
      values: { market: "CN" },
      dates: { period: range },
    });
    await go(2);
    await edit("DE");
    assert.equal(history.entries.length, 4);
    assert.equal(
      history.entries.some((e) => e.snapshot.values.market === "CN"),
      false,
      "new selection removes redo branch",
    );
    const before = history.entries;
    await edit("DE");
    assert.equal(history.entries, before, "same state does not add a step");
    await React.act(async () => history.reset());
    assert.deepEqual(history.snapshot, { values: {}, dates: {} });
    await go(history.index - 1);
    assert.deepEqual(
      history.snapshot,
      { values: { market: "DE" }, dates: { period: range } },
      "reset is undoable",
    );
    await render();
    assert.equal(
      history.snapshot.values.market,
      "DE",
      "same definition renewal preserves history",
    );
    await render("changed");
    assert.equal(history.index, 0);
    assert.equal(history.entries.length, 1);
    await render("one");
    assert.equal(
      history.entries.length,
      1,
      "returning to an earlier definition cannot resurrect discarded history",
    );
    for (let i = 0; i < 70; i++) await edit(String(i));
    assert.equal(history.entries.length, 51);
    assert.equal(history.entries[0].label, "Initial view");
    assert.equal(history.snapshot.values.market, "69");
    await go(0);
    assert.deepEqual(history.snapshot, { values: {}, dates: {} });
    await go(50);
    assert.equal(history.snapshot.values.market, "69");
    await go(100);
    assert.equal(history.index, 50);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, d] of saved) {
      if (d) Object.defineProperty(globalThis, key, d);
      else delete globalThis[key];
    }
  }
});
