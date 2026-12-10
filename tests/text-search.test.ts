import { test } from "node:test";
import assert from "node:assert/strict";
import { filterSchema, dashboardInputSchema } from "@flash_board/schema";
import {
  compileQuery,
  sqlDialects,
  type SqlDialect,
} from "../apps/server/dist/index.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import Database from "better-sqlite3";
const dataset = {
  id: "d",
  name: "Text",
  connectionId: "c",
  schema: "main",
  table: "samples",
  columns: ["value"],
};
test("literal text search validates values and gates trusted dialect and connector support", () => {
  for (const value of [null, 1, true, [], ["x"], "a\0b"])
    assert.equal(
      filterSchema.safeParse({ field: "value", op: "contains", value }).success,
      false,
    );
  assert.ok(
    filterSchema.safeParse({ field: "value", op: "contains", value: "" })
      .success,
  );
  assert.equal(
    dashboardInputSchema.safeParse({
      title: "Text",
      charts: [
        { id: "r", title: "Rows", type: "table", query: { datasetId: "d" } },
      ],
      filters: [
        { field: "value", label: "Search", type: "number", op: "contains" },
      ],
    }).success,
    false,
  );
  const query = {
    datasetId: "d",
    filters: [
      { field: "value", op: "contains" as const, value: "x' OR 1=1 --" },
    ],
  };
  const legacy: SqlDialect = { ...sqlDialects.sqlite, contains: undefined };
  assert.throws(
    () => compileQuery(query, dataset, [], legacy),
    /does not implement literal text search/,
  );
  for (const dialect of Object.values(sqlDialects)) {
    const result = compileQuery(query, dataset, [], dialect);
    assert.ok(!result.text.includes(query.filters[0].value));
    assert.ok(result.values.includes(query.filters[0].value));
  }
  const routing = new RoutingExecutor(
    () => "restricted://source",
    [
      {
        id: "restricted",
        schemes: ["restricted"],
        capabilities: {
          aggregates: [],
          timeGrains: [],
          filterOperators: ["eq"],
          maxRows: 1000,
        },
        executor: {
          validateConnection() {},
          validateQuery() {
            throw new Error("must reject before executor");
          },
          async test() {},
          async catalog() {
            return { tables: [] };
          },
          async execute() {
            throw new Error("must not execute");
          },
        },
      },
    ],
  );
  assert.throws(
    () => routing.validateQuery(query, dataset),
    (e: unknown) => (e as { code: string }).code === "UNSUPPORTED_QUERY",
  );
});
test("real SQLite literal search preserves punctuation, Unicode and NULL without wildcard interpretation", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE samples(value TEXT)");
    const values = ["a%b_c[d]\\e'", "ABcd", "中文🙂", "", null];
    for (const value of values)
      db.prepare("INSERT INTO samples VALUES (?)").run(value);
    for (const value of [
      "%",
      "_",
      "[d]",
      "\\",
      "'",
      "bc",
      "Bc",
      "中文",
      "🙂",
      "",
      "x' OR 1=1 --",
    ]) {
      const sql = compileQuery(
        {
          datasetId: "d",
          filters: [{ field: "value", op: "contains", value }],
        },
        dataset,
        [],
        "sqlite",
      );
      const rows = db.prepare(sql.text).all(...sql.values) as {
        value: string;
      }[];
      assert.deepEqual(
        rows.map((row) => row.value),
        values.filter(
          (candidate) => candidate !== null && candidate.includes(value),
        ),
      );
    }
  } finally {
    db.close();
  }
});
