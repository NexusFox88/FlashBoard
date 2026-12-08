import { test } from "node:test";
import assert from "node:assert/strict";
import { queryResultToCsv } from "./csv.js";
import { createClient, ApiError } from "./index.js";

test("CSV preserves column order, Unicode, quotes, commas, multiline cells and nulls", () => {
  const csv = queryResultToCsv({
    columns: ["country", "label", "amount", "optional"],
    rows: [
      { amount: 12.5, country: "中国", label: 'A,"B"\nC', optional: null },
    ],
    rowCount: 1,
    truncated: false,
  });
  assert.equal(
    csv,
    '"country","label","amount","optional"\r\n"中国","A,""B""\nC","12.5",""\r\n',
  );
  assert.equal(
    queryResultToCsv({
      columns: ["a"],
      rows: [],
      rowCount: 0,
      truncated: false,
    }),
    '"a"\r\n',
  );
});
test("CSV neutralizes spreadsheet formulas in text cells and headers without rewriting numeric values", () => {
  const csv = queryResultToCsv({
    columns: ["=HEADER", "v"],
    rows: [
      { "=HEADER": "  =1+1", v: -42 },
      { "=HEADER": "@SUM(A1)", v: "-2+3" },
      { "=HEADER": "\tcmd", v: "+1" },
      { "=HEADER": "safe", v: { a: 1 } },
    ],
    rowCount: 4,
    truncated: false,
  });
  assert.match(csv, /"'=HEADER"/);
  assert.ok(csv.includes('"\'  =1+1","-42"'));
  assert.ok(csv.includes('"\'@SUM(A1)","\'-2+3"'));
  assert.ok(csv.includes('"\'\tcmd","\'+1"'));
  assert.ok(csv.includes('"safe","{""a"":1}"'));
});
test("export uses existing scoped chart query and carries filters and truncation", async () => {
  let requestBody: unknown;
  const client = createClient({
    baseUrl: "https://example.invalid",
    token: "scoped",
    fetch: async (url, init) => {
      assert.equal(
        String(url),
        "https://example.invalid/api/dashboards/d/charts/c/query",
      );
      assert.equal(
        new Headers(init?.headers).get("Authorization"),
        "Bearer scoped",
      );
      requestBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          columns: ["n"],
          rows: [{ n: 1 }],
          rowCount: 1,
          truncated: true,
        }),
        { status: 200 },
      );
    },
  });
  const output = await client.exportChart("d", "c", [
    { field: "country", op: "eq", value: "US" },
  ]);
  assert.deepEqual(requestBody, {
    filters: [{ field: "country", op: "eq", value: "US" }],
  });
  assert.equal(output.truncated, true);
  assert.equal(output.content, '"n"\r\n"1"\r\n');
  const denied = createClient({
    baseUrl: "https://example.invalid",
    token: "bad",
    fetch: async () =>
      new Response(
        JSON.stringify({ error: { code: "FORBIDDEN", message: "Denied" } }),
        { status: 403 },
      ),
  });
  await assert.rejects(denied.exportChart("d", "c"), ApiError);
});
