import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import {
  datasetRecordSchema,
  semanticViewRecordSchema,
  querySchema,
  resolveSemanticQuery,
  SemanticError,
  type Dataset,
  type SemanticView,
} from "@flash_board/schema";
import { planSemanticLookups } from "../apps/server/src/data/semantic-lookups.js";
import {
  compileGrainGuardedQuery,
  unwrapGuardedResult,
} from "../apps/server/src/data/checked-query.js";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import { DuckDBExecutor } from "../apps/server/src/data/duckdb.js";
import { PostgresExecutor } from "../apps/server/src/data/postgres.js";

function definitions(schema = "main") {
  const source = datasetRecordSchema.parse({
    id: "orders",
    name: "Orders",
    connectionId: "warehouse",
    schema,
    table: "lookup_orders",
    columns: ["id", "tenant", "customer", "amount"],
  });
  const target = datasetRecordSchema.parse({
    id: "customers",
    name: "Customers",
    connectionId: "warehouse",
    schema,
    table: "lookup_customers",
    columns: ["id", "tenant", "industry", "private_note"],
  });
  const customer = semanticViewRecordSchema.parse({
    id: "customers_view",
    name: "Customer segments",
    datasetId: target.id,
    grain: { kind: "rows", keys: ["tenant", "id"] },
    dimensions: [
      { field: "id", type: "number", label: "Customer" },
      { field: "tenant", type: "string", label: "Tenant" },
      { field: "industry", type: "string", label: "Industry" },
      {
        field: "private_note",
        type: "string",
        label: "Note",
        filterable: false,
      },
    ],
    metrics: [
      {
        id: "customers_count",
        kind: "aggregate",
        op: "count",
        label: "Customers",
      },
    ],
  });
  const orders = semanticViewRecordSchema.parse({
    id: "orders_view",
    name: "Revenue",
    datasetId: source.id,
    grain: { kind: "rows", keys: ["tenant", "id"], enforce: false },
    dimensions: [
      { field: "id", type: "number", label: "Order" },
      { field: "tenant", type: "string", label: "Tenant" },
      { field: "customer", type: "number", label: "Customer" },
    ],
    where: { field: "amount", op: "gte", value: 0 },
    metrics: [
      {
        id: "revenue",
        kind: "aggregate",
        op: "sum",
        field: "amount",
        label: "Revenue",
      },
      { id: "orders_count", kind: "aggregate", op: "count", label: "Orders" },
      {
        id: "aov",
        kind: "ratio",
        numerator: "revenue",
        denominator: "orders_count",
        label: "Order value",
      },
    ],
    relationships: [
      {
        id: "customer",
        targetViewId: customer.id,
        cardinality: "many_to_one",
        on: [
          { source: "tenant", target: "tenant" },
          { source: "customer", target: "id" },
        ],
      },
    ],
  });
  return { source, target, orders, customer };
}
const selections = [
  { relationshipId: "customer", field: "industry", as: "sector" },
];
function plan(defs = definitions(), fields = selections) {
  return planSemanticLookups(
    defs.orders,
    defs.source,
    fields,
    (id) => (id === defs.customer.id ? defs.customer : undefined),
    (id) => (id === defs.target.id ? defs.target : undefined),
  );
}
function query(source: Dataset, view: SemanticView, patch = {}) {
  return querySchema.parse({
    datasetId: source.id,
    semantic: { viewId: view.id, metrics: ["aov"] },
    dimensions: ["sector"],
    orderBy: [{ field: "sector", direction: "asc", nulls: "last" }],
    ...patch,
  });
}

test("semantic lookup planning reuses registered relations without mutating definitions or copying metrics", () => {
  const defs = definitions(),
    before = JSON.stringify(defs);
  const p = plan(defs, [
    ...selections,
    { relationshipId: "customer", field: "private_note", as: "note" },
  ]);
  assert.equal(JSON.stringify(defs), before);
  assert.equal(p.dataset.joins?.length, 1);
  assert.deepEqual(p.dataset.joins?.[0].on, [
    { base: "tenant", joined: "tenant" },
    { base: "customer", joined: "id" },
  ]);
  assert.equal(p.dataset.joins?.[0].type, "left");
  assert.equal(p.view.grain.enforce, true);
  assert.deepEqual(p.view.metrics, defs.orders.metrics);
  assert.deepEqual(p.view.where, defs.orders.where);
  assert.equal(
    p.view.dimensions.find((d) => d.field === "note")?.filterable,
    false,
  );
  assert.equal(p.dependencies[0].view, defs.customer);
  assert.equal(p.dependencies[0].dataset, defs.target);
  assert.deepEqual(p.dependencies[0].columns, [
    { field: "industry", as: "sector" },
    { field: "private_note", as: "note" },
  ]);
  assert.throws(
    () =>
      resolveSemanticQuery(
        query(p.dataset, p.view, {
          filters: [{ field: "note", op: "eq", value: "private alpha" }],
        }),
        p.view,
        p.dataset,
      ),
    (e: unknown) =>
      e instanceof SemanticError && e.code === "SEMANTIC_FILTER_FORBIDDEN",
  );
  // The public contract stays closed until lifecycle and embedded execution are wired.
  assert.equal(
    querySchema.safeParse({
      ...query(defs.source, defs.orders),
      semantic: {
        viewId: defs.orders.id,
        metrics: ["aov"],
        relatedDimensions: selections,
      },
    }).success,
    false,
  );
});

test("semantic lookup planning rejects lost policies, unsupported source shapes, incomplete keys and ambiguous aliases", () => {
  const rejects = (
    change: (defs: ReturnType<typeof definitions>) => void,
    code: string,
    fields = selections,
  ) => {
    const defs = definitions();
    change(defs);
    assert.throws(
      () => plan(defs, fields),
      (e: unknown) => e instanceof SemanticError && e.code === code,
    );
  };
  rejects((d) => {
    d.target.connectionId = "other";
  }, "SEMANTIC_RELATIONSHIP_SOURCE");
  rejects((d) => {
    d.orders.relationships![0].on.shift();
  }, "SEMANTIC_RELATIONSHIP_GRAIN");
  rejects((d) => {
    d.customer.dimensions[0].type = "string";
  }, "SEMANTIC_RELATIONSHIP_TYPE");
  rejects((d) => {
    d.orders.relationships![0].cardinality = "many_to_many";
  }, "SEMANTIC_LOOKUP_CARDINALITY");
  rejects((d) => {
    d.orders.relationships![0].cardinality = "one_to_many";
  }, "SEMANTIC_LOOKUP_CARDINALITY");
  rejects((d) => {
    d.orders.relationships![0].cardinality = "one_to_one";
  }, "SEMANTIC_RELATIONSHIP_GRAIN");
  rejects((d) => {
    d.customer.where = { field: "industry", op: "eq", value: "Retail" };
  }, "SEMANTIC_LOOKUP_CONDITION");
  rejects((d) => {
    d.target = {
      ...d.target,
      schema: undefined,
      table: undefined,
      sql: { text: "SELECT 1", parameters: [] },
      fields: [],
    } as Dataset;
  }, "SEMANTIC_LOOKUP_SOURCE");
  rejects((d) => {
    d.source = {
      ...d.source,
      schema: undefined,
      table: undefined,
      sql: { text: "SELECT 1", parameters: [] },
      fields: [],
    } as Dataset;
  }, "SEMANTIC_LOOKUP_SOURCE");
  rejects((d) => {
    d.target.joins = [
      {
        type: "left",
        schema: "main",
        table: "x",
        on: [{ base: "id", joined: "id" }],
        columns: [{ field: "id", as: "extra" }],
      },
    ];
  }, "SEMANTIC_LOOKUP_SOURCE");
  rejects((d) => {
    d.customer.dimensions = d.customer.dimensions.filter(
      (x) => x.field !== "industry",
    );
  }, "SEMANTIC_LOOKUP_DIMENSION");
  rejects((d) => {
    d.orders.relationships!.push(d.orders.relationships![0]);
  }, "SEMANTIC_LOOKUP_RELATIONSHIP");
  rejects((d) => {
    d.orders.relationships![0].targetViewId = "absent";
  }, "SEMANTIC_LOOKUP_UNAVAILABLE");
  for (const alias of ["amount", "revenue", "orders_count", "aov"])
    rejects(() => {}, "SEMANTIC_LOOKUP_ALIAS", [
      { ...selections[0], as: alias },
    ]);
  rejects(() => {}, "SEMANTIC_LOOKUP_ALIAS", [...selections, ...selections]);
  rejects(() => {}, "SEMANTIC_LOOKUP_SELECTION", [
    { ...selections[0], as: "\0" },
  ]);
  rejects(() => {}, "SEMANTIC_LOOKUP_SELECTION", []);
  rejects((d) => {
    for (let i = 0; i < 6; i++)
      d.orders.relationships![0].on.push({ source: "x" + i, target: "x" + i });
  }, "SEMANTIC_LOOKUP_LIMIT");
  rejects(
    (d) => {
      for (let i = 0; i < 4; i++)
        d.orders.relationships!.push({
          ...d.orders.relationships![0],
          id: "r" + i,
        });
    },
    "SEMANTIC_LOOKUP_LIMIT",
    Array.from({ length: 4 }, (_, i) => ({
      ...selections[0],
      relationshipId: "r" + i,
      as: "s" + i,
    })),
  );
  rejects((d) => {
    for (let i = 0; i < 27; i++) {
      d.source.columns.push("c" + i);
      d.orders.dimensions.push({
        field: "c" + i,
        label: "c",
        type: "string",
        filterable: true,
      });
    }
  }, "SEMANTIC_LOOKUP_LIMIT");
});

test("semantic lookups support repeated and self targets with explicit aliases, without traversing outbound relationships", () => {
  const defs = definitions();
  defs.orders.relationships!.push({
    ...defs.orders.relationships![0],
    id: "secondary",
  });
  defs.customer.relationships = [
    {
      id: "unselected",
      targetViewId: "unavailable",
      cardinality: "many_to_many",
      on: [{ source: "id", target: "id" }],
    },
  ];
  const p = plan(defs, [
    ...selections,
    { ...selections[0], relationshipId: "secondary", as: "second" },
  ]);
  assert.equal(p.dataset.joins?.length, 2);
  assert.equal(p.dependencies.length, 2);
  const self = {
    ...defs.customer,
    relationships: [
      {
        id: "self",
        targetViewId: defs.customer.id,
        cardinality: "one_to_one" as const,
        on: [
          { source: "tenant", target: "tenant" },
          { source: "id", target: "id" },
        ],
      },
    ],
  };
  const result = planSemanticLookups(
    self,
    defs.target,
    [{ relationshipId: "self", field: "industry", as: "copied" }],
    () => self,
    () => defs.target,
  );
  assert.equal(result.dataset.joins?.[0].table, "lookup_customers");
});

for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  test(
    `${engine}: automatic semantic lookup preserves tenant totals and rejects fan-out/null grain in the result statement`,
    { skip: engine === "postgres" && !process.env.TEST_DATABASE_URL },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-lookups-"));
      const path = join(dir, `source.${engine}`);
      const fixtureFile = await readFile(
        new URL("fixture.sql", import.meta.url),
        "utf8",
      );
      const fixture = fixtureFile
        .split(
          "-- BEGIN SEMANTIC LOOKUP FIXTURE (also executed by SQLite and DuckDB tests)\n",
        )[1]
        ?.split("-- END SEMANTIC LOOKUP FIXTURE")[0];
      assert.ok(fixture);
      try {
        if (engine === "sqlite") {
          const db = new Database(path);
          try {
            db.exec(fixture);
          } finally {
            db.close();
          }
        }
        if (engine === "duckdb") {
          const db = await DuckDBInstance.create(path);
          const c = await db.connect();
          try {
            await c.run(fixture);
          } finally {
            c.closeSync();
            db.closeSync();
          }
        }
        const executor =
          engine === "sqlite"
            ? new SQLiteExecutor()
            : engine === "duckdb"
              ? new DuckDBExecutor()
              : new PostgresExecutor();
        const credential =
          engine === "postgres"
            ? process.env.TEST_DATABASE_URL!
            : `${engine}://${path}`;
        const defs = definitions(engine === "postgres" ? "public" : "main");
        const execute = async (
          definitions = defs,
          patch = {},
          fields = selections,
          tenant = "alpha",
        ) => {
          const p = plan(definitions, fields);
          const resolved = resolveSemanticQuery(
            query(p.dataset, p.view, patch),
            p.view,
            p.dataset,
          );
          const guard = await compileGrainGuardedQuery(
            {
              dialect: engine,
              dataset: p.dataset,
              view: p.view,
              authorizationFilters: [
                { field: "tenant", op: "eq", value: tenant },
              ],
            },
            resolved,
          );
          return unwrapGuardedResult(
            await executor.executeStatement(credential, guard.statement),
            guard,
          );
        };
        const rows = (await execute()).rows;
        assert.deepEqual(
          rows.map((r) => [
            r.sector,
            Number(r.revenue),
            Number(r.orders_count),
            Number(r.aov),
          ]),
          [
            ["Retail", 40, 1, 40],
            ["Software", 30, 2, 15],
            [null, 12, 2, 6],
          ],
        );
        const total = await execute(defs, { dimensions: [], orderBy: [] });
        assert.equal(Number(total.rows[0].revenue), 82);
        assert.equal(Number(total.rows[0].aov), 16.4);
        assert.equal(
          Number(
            (
              await execute(defs, {
                filters: [{ field: "sector", op: "eq", value: "Software" }],
              })
            ).rows[0].revenue,
          ),
          30,
        );
        assert.deepEqual((await execute(defs, { offset: 99 })).rows, []);
        assert.equal(
          (await execute(defs, {}, selections, "empty")).rows.length,
          0,
        );
        assert.deepEqual(
          (await execute(defs, {}, selections, "beta")).rows.map(
            (r) => r.sector,
          ),
          ["Private beta"],
        );
        const quoted = 'sector"quoted';
        assert.equal(
          (
            await execute(defs, { dimensions: [quoted], orderBy: [] }, [
              { ...selections[0], as: quoted },
            ])
          ).rows.length,
          3,
        );
        const double = structuredClone(defs);
        double.orders.relationships!.push({
          ...double.orders.relationships![0],
          id: "secondary",
        });
        assert.equal(
          Number(
            (
              await execute(double, { dimensions: [], orderBy: [] }, [
                ...selections,
                { ...selections[0], relationshipId: "secondary", as: "second" },
              ])
            ).rows[0].revenue,
          ),
          82,
        );
        for (const [side, table] of [
          ["target", "lookup_duplicate_customers"],
          ["source", "lookup_duplicate_orders"],
          ["source", "lookup_null_orders"],
        ] as const) {
          const bad = structuredClone(defs);
          bad[side].table = table;
          for (const patch of [
            {},
            { offset: 999 },
            { filters: [{ field: "sector", op: "eq", value: "Retail" }] },
            { aggregateFilters: [{ field: "aov", op: "gt", value: 999999 }] },
          ])
            await assert.rejects(
              execute(bad, patch),
              (e: unknown) =>
                e instanceof Error &&
                "code" in e &&
                e.code === "SEMANTIC_GRAIN_VIOLATION",
            );
          // A defect in alpha's matched domain does not claim to invalidate beta.
          assert.equal(
            (await execute(bad, {}, selections, "beta")).rows.length,
            1,
          );
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
