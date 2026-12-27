import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, createClient } from "@flash_board/client";
import {
  ApiError as ViewerError,
  createViewerClient,
} from "@flash_board/client/viewer";
import * as viewer from "@flash_board/schema/viewer";
import * as full from "@flash_board/schema";

test("viewer SDK exposes only dashboard reads, governed queries and chart export", () => {
  const v = createViewerClient({
    baseUrl: "https://app.example",
    token: "viewer",
  });
  assert.deepEqual(Object.keys(v).sort(), [
    "analyticsCatalog",
    "exportChart",
    "getDashboard",
    "queryAnalytics",
    "queryChart",
  ]);
  assert.equal(ApiError, ViewerError);
});

for (const make of [createClient, createViewerClient]) {
  const id = "a/b",
    query = { viewId: "orders", metrics: ["revenue"] };
  const good = {
    columns: ["revenue"],
    rows: [{ revenue: "5400.00" }],
    rowCount: 1,
    truncated: false,
  };
  const options = { baseUrl: "https://bi.example", token: "viewer" };
  test(
    make.name + " preserves exact data and cancellation on a signed request",
    async () => {
      const signal = new AbortController().signal;
      const v = make({
        ...options,
        fetch: async (url, init) => {
          assert.equal(
            url,
            options.baseUrl + "/api/dashboards/a%2Fb/analytics/query",
          );
          assert.equal(init.signal, signal);
          assert.equal(init.redirect, "error");
          assert.equal(init.headers.Authorization, "Bearer viewer");
          assert.deepEqual(JSON.parse(init.body), query);
          return Response.json(good);
        },
      });
      assert.deepEqual(await v.queryAnalytics(id, query, { signal }), good);
    },
  );
  test(
    make.name +
      " rejects malformed successful responses without echoing private data",
    async () => {
      for (const input of [
        null,
        { ...good, columns: [42] },
        { ...good, rows: [null] },
        { ...good, rowCount: 2 },
        { ...good, truncated: "secret" },
      ]) {
        const v = make({ ...options, fetch: async () => Response.json(input) });
        for (const p of [
          () => v.queryAnalytics(id, query),
          () => v.queryChart(id, "orders"),
          () => v.exportChart(id, "orders"),
        ])
          await assert.rejects(
            p,
            (e) =>
              e instanceof ApiError &&
              e.code === "INVALID_RESPONSE" &&
              !e.message.includes("secret"),
          );
      }
    },
  );
  test(
    make.name + " never retries a denied field or exports a denied result",
    async () => {
      let calls = 0;
      const v = make({
        ...options,
        fetch: async () => {
          calls++;
          return calls === 1
            ? Response.json(
                { error: { code: "FORBIDDEN", message: "Not allowed" } },
                { status: 403 },
              )
            : Response.json({ ...good, exportCsv: false });
        },
      });
      await assert.rejects(
        v.queryAnalytics(id, { ...query, dimensions: ["tenant"] }),
        { code: "FORBIDDEN", status: 403 },
      );
      await assert.rejects(v.exportChart(id, "orders"), {
        code: "VIEWER_OPERATION_DENIED",
        status: 403,
      });
      assert.equal(calls, 2);
    },
  );
}

test("browser parsers preserve the authoring schema's safe diagnostics and formatting", () => {
  const issue = {
    code: "invalid",
    message: "Unsupported",
    path: ["x", 0],
    pointer: "/x/0",
  };
  const cases = {
    databaseFailureSchema: [
      { reason: "connection", retryable: true },
      { reason: "other", retryable: false },
      { reason: "tls", retryable: false, sql: "private" },
    ],
    validationIssuesSchema: [
      [issue],
      [{ ...issue, path: [-1] }],
      [{ ...issue, path: Array(41).fill("x") }],
      [{ ...issue, message: "x".repeat(513) }],
      Array(52).fill(issue),
      [{ ...issue, raw: "private" }],
    ],
    metricFormatSchema: [
      {},
      { precision: 0 },
      { precision: 13 },
      { style: "percent", precision: 2 },
      { style: "currency" },
      { style: "currency", currency: "USD" },
      { style: "number", currency: "a" },
    ],
    reportingTimezoneSchema: [
      "UTC",
      "America/Los_Angeles",
      "Not/AZone",
      "+0500",
      "",
    ],
  };
  for (const [name, values] of Object.entries(cases)) {
    for (const value of [...values, null, 42, undefined]) {
      const a = viewer[name].safeParse(value),
        b = full[name].safeParse(value);
      assert.equal(a.success, b.success, name);
      if (a.success) assert.deepEqual(a.data, b.data, name);
    }
  }
});

for (const method of ["getDashboard", "analyticsCatalog"]) {
  test(
    method + " aborts pending metadata when the host switches accounts",
    async () => {
      const controller = new AbortController();
      const client = createViewerClient({
        baseUrl: "https://analytics.example",
        token: "viewer",
        fetch: async (_url, init) =>
          new Promise((_, reject) => {
            assert.equal(init.signal, controller.signal);
            init.signal.addEventListener(
              "abort",
              () => reject(init.signal.reason),
              { once: true },
            );
          }),
      });
      const pending = client[method]("sales", { signal: controller.signal });
      controller.abort();
      await assert.rejects(pending, { code: "REQUEST_CANCELLED" });
    },
  );
}
