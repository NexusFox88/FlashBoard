import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import {
  metricText,
  resultFormat,
  resultText,
} from "../packages/react/dist/format.js";
import { Plot } from "../packages/react/dist/plot.js";
import { queryResultToCsv } from "@flash_board/client";
const currency = { style: "currency", currency: "USD", precision: 2 };
const percent = { style: "percent", precision: 2 };

test("reporting time labels retain DST offsets and do not guess naive timestamp zones", () => {
  const data = { timezones: { period: "America/New_York" } };
  const early = resultText(data, "period", "2026-11-01T05:00:00Z");
  const late = resultText(data, "period", "2026-11-01T06:00:00Z");
  assert.match(early, /GMT-4/);
  assert.match(late, /GMT-5/);
  assert.notEqual(early, late);
  assert.equal(
    resultText(data, "period", "2026-11-01 01:00:00"),
    "2026-11-01 01:00:00",
  );
  assert.equal(resultText(data, "period", null), "—");
  assert.equal(
    resultText(
      { timezones: { period: "invalid" } },
      "period",
      "2026-11-01T05:00:00Z",
    ),
    "2026-11-01T05:00:00Z",
  );
});

test("metric formatting preserves exact decimal strings, NULL, zero and unformatted export", () => {
  assert.equal(
    metricText("9007199254740993.25", currency, "en-US"),
    "$9,007,199,254,740,993.25",
  );
  assert.equal(metricText("-1234.567", currency, "en-US"), "-$1,234.57");
  assert.equal(metricText("0.12345", percent, "en-US"), "12.35%");
  assert.equal(metricText(75, percent, "en-US"), "7,500.00%");
  assert.equal(metricText(0, currency, "en-US"), "$0.00");
  assert.equal(metricText(null, currency, "en-US"), "—");
  assert.equal(
    metricText("1234.5", { style: "number", precision: 3 }, "de-DE"),
    "1.234,500",
  );
  assert.equal(metricText("not a number", currency, "en-US"), "not a number");
  assert.equal(metricText(false, percent, "en-US"), "false");
  assert.equal(metricText("1234.5000", undefined, "en-US"), "1234.5000");
  assert.equal(
    metricText("12.25", { ...currency, precision: 999 }, "en-US"),
    "12.25",
  );
  assert.equal(resultFormat({ formats: {} }, "constructor"), undefined);
  const data = {
    columns: ["amount"],
    rows: [{ amount: "9007199254740993.25" }],
    rowCount: 1,
    truncated: false,
    formats: { amount: currency },
  };
  assert.equal(queryResultToCsv(data), '"amount"\r\n"9007199254740993.25"\r\n');
});

test("plots format accessible values and common axes while identifying mixed units", () => {
  const data = {
    columns: ["country", "amount", "share"],
    rows: [{ country: "US", amount: "3000.00", share: 0.75 }],
    rowCount: 1,
    truncated: false,
    formats: { amount: currency, share: percent },
  };
  const chart = {
    id: "c",
    title: "Sales",
    type: "bar",
    x: "country",
    y: "amount",
    query: { datasetId: "d" },
  };
  const doc = new JSDOM(
    renderToStaticMarkup(
      React.createElement(Plot, { chart, data, onSelect() {} }),
    ),
  );
  try {
    assert.match(
      doc.window.document.querySelector(".fb-point").getAttribute("aria-label"),
      /\$3,000\.00/,
    );
    assert.match(
      doc.window.document.querySelector(".fb-point title").textContent,
      /\$3,000\.00/,
    );
    assert.match(
      doc.window.document.querySelector(".fb-axis").textContent,
      /\$/,
    );
  } finally {
    doc.window.close();
  }
  const mixed = renderToStaticMarkup(
    React.createElement(Plot, {
      chart: { ...chart, series: [{ field: "amount" }, { field: "share" }] },
      data,
      onSelect() {},
    }),
  );
  assert.match(mixed, /75\.00%/);
  assert.match(mixed, /shared axis shows unformatted values/);
});

test("dashboard KPI and table share semantic formats without changing source data", async () => {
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
  const { DashboardView } = await import("../packages/react/dist/index.js");
  const root = createRoot(document.getElementById("root"));
  const data = {
    columns: ["amount", "share", "missing"],
    rows: [{ amount: "3000.00", share: "0.75", missing: null }],
    rowCount: 1,
    truncated: false,
    formats: { amount: currency, share: percent, missing: currency },
  };
  const original = JSON.stringify(data);
  try {
    await React.act(async () => {
      root.render(
        React.createElement(DashboardView, {
          dashboard: {
            id: "d",
            title: "Sales",
            createdAt: "",
            updatedAt: "",
            charts: [
              {
                id: "k",
                title: "Revenue",
                type: "metric",
                y: "amount",
                query: { datasetId: "source" },
              },
              {
                id: "t",
                title: "Details",
                type: "table",
                query: { datasetId: "source" },
              },
            ],
          },
          client: { queryChart: async () => data },
        }),
      );
    });
    assert.equal(document.querySelector(".fb-metric").textContent, "$3,000.00");
    assert.deepEqual(
      [...document.querySelectorAll("td")].map((cell) => cell.textContent),
      ["$3,000.00", "75.00%", "—"],
    );
    assert.equal(document.querySelector("td").title, "3000.00");
    assert.equal(JSON.stringify(data), original);
  } finally {
    await React.act(async () => root.unmount());
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
});
