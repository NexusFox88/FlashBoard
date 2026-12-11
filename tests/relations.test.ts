import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import pg from "pg";
import {
  datasetInputSchema,
  querySchema,
  type Query,
  type Filter,
} from "@flash_board/schema";
import { compileQuery, sqlDialects } from "../apps/server/dist/index.js";
import type { RelationalDataset } from "../apps/server/src/data/relations.js";

const dataset: RelationalDataset = {
  id: "d",
  name: "Joined events",
  connectionId: "c",
  schema: "main",
  table: "events",
  columns: ["tenant", "amount", "category"],
  joins: [
    {
      type: "left",
      schema: "main",
      table: "labels",
      on: [
        { base: "key", joined: "key" },
        { base: "tenant", joined: "tenant" },
      ],
      columns: [{ field: "label", as: "category" }],
    },
  ],
};
const policy: Filter[] = [{ field: "tenant", op: "eq", value: "alpha" }];
const fixture = `
CREATE TABLE events (tenant VARCHAR, key INTEGER, amount INTEGER);
CREATE TABLE labels (tenant VARCHAR, key INTEGER, label VARCHAR);
INSERT INTO events VALUES ('alpha',1,10),('alpha',2,20),('alpha',3,30),('beta',1,90000);
INSERT INTO labels VALUES ('alpha',1,'Retail'),('alpha',2,'Online'),('beta',1,'Private'),('beta',3,'Private');`;
const total: Query = {
  datasetId: "d",
  metrics: [{ op: "sum", field: "amount", as: "total" }],
};

async function assertJoinedResults(
  run: (
    q: Query,
    d?: RelationalDataset,
    filters?: Filter[],
  ) => Promise<Record<string, unknown>[]>,
) {
  const rows = await run({
    datasetId: "d",
    orderBy: [{ field: "amount", direction: "asc" }],
  });
  assert.deepEqual(rows, [
    { tenant: "alpha", amount: 10, category: "Retail" },
    { tenant: "alpha", amount: 20, category: "Online" },
    { tenant: "alpha", amount: 30, category: null },
  ]);
  assert.equal(Number((await run(total))[0].total), 60);
  const inner = structuredClone(dataset);
  inner.joins![0].type = "inner";
  assert.equal(Number((await run(total, inner))[0].total), 30);
  const grouped = await run({
    ...total,
    dimensions: ["category"],
    orderBy: [{ field: "category", direction: "asc", nulls: "last" }],
  });
  assert.deepEqual(
    grouped.map((r) => [r.category, Number(r.total)]),
    [
      ["Online", 20],
      ["Retail", 10],
      [null, 30],
    ],
  );
  const expression: Query = {
    ...total,
    where: {
      any: [
        { field: "tenant", op: "eq", value: "beta" },
        { field: "category", op: "eq", value: "Retail" },
      ],
    },
  };
  assert.equal(Number((await run(expression))[0].total), 10);
  assert.equal(
    (
      await run(expression, dataset, [
        ...policy,
        { field: "category", op: "eq", value: "Private" },
      ])
    )[0].total,
    null,
  );
  assert.equal(
    (
      await run({
        ...total,
        filters: [{ field: "category", op: "eq", value: "x' OR 1=1 --" }],
      })
    )[0].total,
    null,
  );
  const conditional = await run({
    datasetId: "d",
    metrics: [
      { op: "sum", field: "amount", as: "total" },
      {
        op: "sum",
        field: "amount",
        as: "retail",
        filters: [{ field: "category", op: "contains", value: "Ret" }],
      },
    ],
    ratios: [{ numerator: "retail", denominator: "total", as: "fraction" }],
    aggregateFilters: [{ field: "retail", op: "gt", value: 0 }],
  });
  assert.equal(Number(conditional[0].retail), 10);
  assert.ok(Math.abs(Number(conditional[0].fraction) - 1 / 6) < 1e-10);
  const paged = await run({
    datasetId: "d",
    dimensions: ["category"],
    orderBy: [{ field: "category", direction: "asc", nulls: "last" }],
    limit: 1,
    offset: 1,
  });
  assert.deepEqual(
    paged.map((r) => r.category),
    ["Retail"],
  );
  // An incomplete ON is not repaired by a root tenant policy: the owner must register tenant equality.
  const incomplete = structuredClone(dataset);
  incomplete.joins![0].on = [{ base: "key", joined: "key" }];
  const unsafe = await run(
    {
      datasetId: "d",
      filters: [{ field: "category", op: "eq", value: "Private" }],
    },
    incomplete,
  );
  assert.equal(unsafe.length, 2);
}

test("internal relational compiler executes composite left/inner joins and preserves scoped expressions on SQLite", async () => {
  const db = new Database(":memory:");
  try {
    db.exec(fixture);
    const run = async (
      query: Query,
      source: RelationalDataset = dataset,
      filters = policy,
    ) => {
      const c = compileQuery(query, source, filters, "sqlite");
      const statement = db.prepare(c.text);
      assert.equal(statement.readonly, true);
      return statement.all(...c.values).slice(0, c.limit) as Record<
        string,
        unknown
      >[];
    };
    await assertJoinedResults(run);
    db.exec("INSERT INTO labels VALUES ('alpha',1,'Duplicate')");
    assert.equal(
      Number((await run(total))[0].total),
      70,
      "one-to-many joins have ordinary SQL fanout",
    );
    const multiple = structuredClone(dataset);
    multiple.columns.push("second");
    multiple.joins!.push({
      ...structuredClone(dataset.joins![0]),
      columns: [{ field: "label", as: "second" }],
    });
    assert.equal(
      (
        await run(
          {
            datasetId: "d",
            filters: [{ field: "category", op: "eq", value: "Online" }],
          },
          multiple,
        )
      )[0].second,
      "Online",
    );
  } finally {
    db.close();
  }
});

test("internal relational compiler executes the same join contract on DuckDB", async () => {
  const instance = await DuckDBInstance.create(":memory:");
  const db = await instance.connect();
  try {
    await db.run(fixture);
    await assertJoinedResults(
      async (query, source: RelationalDataset = dataset, filters = policy) => {
        const c = compileQuery(query, source, filters, "duckdb");
        const statement = await db.prepare(c.text);
        try {
          statement.bind(c.values as Parameters<typeof statement.bind>[0]);
          const result = await statement.runAndReadAll();
          return result.getRowObjectsJson().slice(0, c.limit) as Record<
            string,
            unknown
          >[];
        } finally {
          statement.destroySync();
        }
      },
    );
  } finally {
    db.closeSync();
    instance.closeSync();
  }
});

test(
  "internal joined projection and policies execute against the real PostgreSQL fixture",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const db = new pg.Client({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    await db.connect();
    try {
      await db.query("BEGIN READ ONLY");
      const source: RelationalDataset = {
        id: "d",
        name: "Self lookup",
        connectionId: "c",
        schema: "public",
        table: "sales",
        columns: ["tenant_id", "revenue", "label"],
        joins: [
          {
            type: "left",
            schema: "public",
            table: "sales",
            on: [
              { base: "id", joined: "id" },
              { base: "tenant_id", joined: "tenant_id" },
            ],
            columns: [{ field: "country", as: "label" }],
          },
        ],
      };
      const c = compileQuery(
        {
          datasetId: "d",
          dimensions: ["label"],
          metrics: [{ op: "sum", field: "revenue", as: "amount" }],
          orderBy: [{ field: "label", direction: "asc" }],
        },
        source,
        [{ field: "tenant_id", op: "eq", value: "alpha" }],
      );
      const result = await db.query(c.text, c.values);
      assert.deepEqual(
        result.rows.map((r) => [r.label, Number(r.amount)]),
        [
          ["CN", 2400],
          ["US", 3000],
        ],
      );
    } finally {
      await db.end();
    }
  },
);

test("joined field maps reject ambiguous or unexposed inputs and public dataset schema accepts joins but query overrides remain closed", () => {
  const { id: _id, ...input } = dataset;
  assert.equal(datasetInputSchema.safeParse(input).success, true);
  const { joins: _joins, ...singleTable } = input;
  assert.equal(datasetInputSchema.safeParse(singleTable).success, true);
  assert.equal(
    querySchema.safeParse({ datasetId: "d", joins: dataset.joins }).success,
    false,
  );
  for (const field of ["key", "label", "flashboard_join_0.label"])
    assert.throws(
      () => compileQuery({ datasetId: "d", dimensions: [field] }, dataset),
      /not registered/,
    );
  const duplicate = structuredClone(dataset);
  duplicate.joins![0].columns.push({ field: "tenant", as: "category" });
  assert.throws(
    () => compileQuery(total, duplicate),
    /unique registered aliases/,
  );
  duplicate.joins![0].columns = [{ field: "label", as: "unregistered" }];
  assert.throws(
    () => compileQuery(total, duplicate),
    /unique registered aliases/,
  );
  for (const patch of [
    { type: "cross" },
    { on: [] },
    { columns: [] },
    { schema: "bad\0schema" },
    { sql: "1=1" },
  ]) {
    const source = structuredClone(dataset);
    Object.assign(source.joins![0], patch);
    assert.throws(() => compileQuery(total, source));
  }
  const tooMany = structuredClone(dataset);
  tooMany.joins = Array.from({ length: 4 }, () =>
    structuredClone(dataset.joins![0]),
  );
  assert.throws(() => compileQuery(total, tooMany));
  // Compiler shape checks are not real-engine compatibility certification.
  for (const dialect of Object.values(sqlDialects)) {
    const q = compileQuery(
      {
        ...total,
        filters: [{ field: "category", op: "eq", value: "x' OR 1=1 --" }],
      },
      dataset,
      policy,
      dialect,
    );
    assert.ok(q.text.includes("LEFT JOIN"));
    assert.ok(q.text.includes("flashboard_result"));
    assert.ok(!q.text.includes("x' OR 1=1 --"));
    assert.ok(q.values.includes("x' OR 1=1 --"));
    assert.ok(q.values.includes("alpha"));
  }
});
