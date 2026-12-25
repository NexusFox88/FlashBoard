import { sqlTestRuntime, fileSourceUri } from "./sql-test-runtime.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import { DuckDBInstance } from "@duckdb/node-api";
import { createClient, ApiError } from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { unwrapGuardedResult } from "../apps/server/src/data/checked-query.js";
import type { SemanticViewInput } from "@flash_board/schema";

for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  for (const sql of [false, true])
    test(
      `${engine}/${sql ? "SQL" : "table"}: same-statement grain guard rejects fan-out before query/CSV, even empty pages`,
      {
        skip:
          (sql && !process.env.SQL_PYTHON) ||
          (engine === "postgres" && !process.env.TEST_DATABASE_URL),
      },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-grain-guard-"));
        const source = join(dir, `source.${engine}`);
        const fixture =
          "CREATE TABLE sales(id INTEGER,tenant_id TEXT,country TEXT,revenue INTEGER); INSERT INTO sales VALUES(1,'alpha','US',10),(2,'alpha','US',20),(1,'beta','US',99999)";
        if (engine === "sqlite") {
          const db = new Database(source);
          db.exec(fixture);
          db.close();
        }
        if (engine === "duckdb") {
          const db = await DuckDBInstance.create(source);
          const c = await db.connect();
          await c.run(fixture);
          c.closeSync();
          db.closeSync();
        }
        const config = {
          port: 0,
          dataDir: join(dir, "state"),
          adminToken: "guard-admin-private-token-minimum-32",
          tokenSecret: "guard-signature-private-secret-32",
          connectionKey: Buffer.alloc(32, 6).toString("base64"),
          sqlPython: process.env.SQL_PYTHON,
          ...sqlTestRuntime(),
        };
        const server = await createServer(config);
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        try {
          const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
          const admin = createClient({ baseUrl, token: config.adminToken });
          const schema = engine === "postgres" ? "public" : "main";
          const connection = await admin.createConnection({
            name: engine,
            connectionString:
              engine === "postgres"
                ? process.env.TEST_DATABASE_URL!
                : fileSourceUri(engine, source),
          });
          const columns = ["id", "tenant_id", "country", "revenue"];
          const sqlDefinition = {
            text: `SELECT id,tenant_id,country,revenue FROM ${schema}.sales WHERE tenant_id=:tenant AND revenue>=:minimum`,
            parameters: [
              {
                name: "tenant",
                source: "identity" as const,
                type: "string" as const,
              },
              {
                name: "minimum",
                source: "user" as const,
                type: "number" as const,
              },
            ],
          };
          const context = {
            identity: { tenant: "alpha" },
            values: { minimum: 0 },
          };
          const ds = await admin.createDataset({
            name: "Sales",
            connectionId: connection.id,
            columns,
            ...(sql
              ? { sql: sqlDefinition, validation: context }
              : { schema, table: "sales" }),
          });
          const input: SemanticViewInput = {
            name: "Checked sales",
            datasetId: ds.id,
            grain: { kind: "rows", keys: ["tenant_id", "id"], enforce: true },
            dimensions: [
              {
                field: "country",
                label: "Country",
                type: "string",
                filterable: true,
              },
            ],
            where: { field: "revenue", op: "gte", value: 0 },
            metrics: [
              {
                id: "total",
                label: "Revenue",
                kind: "aggregate",
                op: "sum",
                field: "revenue",
              },
            ],
          };
          const view = await admin.createSemanticView(input);
          const query = {
            datasetId: ds.id,
            semantic: { viewId: view.id, metrics: ["total"] },
            dimensions: ["country"],
            orderBy: [{ field: "country", direction: "asc" as const }],
            ...(sql ? { parameters: context.values } : {}),
          };
          const dashboard = await admin.createDashboard({
            title: "Checked revenue",
            charts: [
              {
                id: "sales",
                title: "Revenue",
                type: "bar",
                x: "country",
                y: "total",
                query,
                drilldown: {
                  dimensions: [],
                  details: {
                    columns: ["id", "revenue"],
                    orderBy: [{ field: "id", direction: "asc" }],
                    limit: 1,
                  },
                },
              },
            ],
          });
          const policy = {
            allowedOrigins: ["https://host.example"],
            ...(sql
              ? { identity: { [ds.id]: context.identity } }
              : {
                  rowFilters: [
                    { field: "tenant_id", op: "eq" as const, value: "alpha" },
                  ],
                }),
          };
          const session = await admin.createEmbed(dashboard.id, policy);
          const viewer = createClient({
            baseUrl,
            token: session.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          const expected = engine === "postgres" ? 5400 : 30;
          const result = await viewer.queryChart(dashboard.id, "sales");
          assert.equal(
            result.rows.reduce((sum, r) => sum + Number(r.total), 0),
            expected,
          );
          assert.deepEqual(result.columns, ["country", "total"]);
          assert.ok(!JSON.stringify(result).includes("flashboard_guard"));
          const emptyPage = await viewer.queryChart(dashboard.id, "sales", [], {
            page: 10,
          });
          assert.equal(emptyPage.rowCount, 0);
          assert.equal(emptyPage.rows.length, 0);
          assert.equal(emptyPage.truncated, false);
          const details = await viewer.queryChart(dashboard.id, "sales", [], {
            drill: { values: [], details: true },
          });
          assert.equal(details.rowCount, 1);
          assert.equal(details.truncated, true);
          assert.deepEqual(details.columns, ["id", "revenue"]);
          const csv = await viewer.exportChart(dashboard.id, "sales");
          assert.doesNotMatch(csv.content, /99999|99000|flashboard_guard/);
          const check = await admin.checkSemanticView(
            view.id,
            sql ? context : {},
          );
          assert.equal(check.consistency, "single-statement");
          assert.equal(check.status, "valid");
          if (sql) {
            const empty = await admin.query({
              ...query,
              identity: { tenant: "absent" },
            });
            assert.deepEqual(empty.rows, []);
            assert.equal(
              (
                await admin.checkSemanticView(view.id, {
                  ...context,
                  identity: { tenant: "absent" },
                })
              ).status,
              "empty",
            );
            const bounded = await admin.query({
              ...query,
              parameters: { minimum: engine === "postgres" ? 1500 : 15 },
              identity: context.identity,
            });
            assert.equal(
              bounded.rows.reduce((sum, r) => sum + Number(r.total), 0),
              engine === "postgres" ? 3300 : 20,
            );
            const nullSource = await admin.createDataset({
              name: "Null identity",
              connectionId: connection.id,
              columns,
              sql: {
                ...sqlDefinition,
                text: sqlDefinition.text.replace(
                  "SELECT id,",
                  "SELECT NULL AS id,",
                ),
              },
              validation: context,
            });
            const nullView = await admin.createSemanticView({
              ...input,
              datasetId: nullSource.id,
            });
            await assert.rejects(
              admin.query({
                ...query,
                datasetId: nullSource.id,
                semantic: { viewId: nullView.id, metrics: ["total"] },
                identity: context.identity,
              }),
              (e: unknown) =>
                e instanceof ApiError && e.code === "SEMANTIC_GRAIN_VIOLATION",
            );
          }
          const aliased = await admin.createSemanticView({
            ...input,
            metrics: [
              {
                id: "flashboard_guard_present",
                label: "Revenue",
                kind: "aggregate",
                op: "sum",
                field: "revenue",
              },
            ],
          });
          const collision = await admin.query({
            ...query,
            semantic: {
              viewId: aliased.id,
              metrics: ["flashboard_guard_present"],
            },
            ...(sql ? { identity: context.identity } : {}),
          });
          assert.deepEqual(collision.columns, [
            "country",
            "flashboard_guard_present",
          ]);
          const state = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete state.assetHistory;
          assert.equal(state.schemaVersion, 26);
          assert.throws(() => parseMetadata({ ...state, schemaVersion: 21 }));
          // A plain one-to-many self-join or duplicate-producing SQL breaks the declared row grain.
          const bad = await admin.createDataset({
            name: "Fanout",
            connectionId: connection.id,
            columns,
            ...(sql
              ? {
                  sql: {
                    ...sqlDefinition,
                    text: `${sqlDefinition.text} UNION ALL ${sqlDefinition.text}`,
                  },
                  validation: context,
                }
              : {
                  schema,
                  table: "sales",
                  joins: [
                    {
                      type: "left" as const,
                      schema,
                      table: "sales",
                      on: [{ base: "country", joined: "country" }],
                      columns: [{ field: "country", as: "joined_country" }],
                    },
                  ],
                  columns: [...columns, "joined_country"],
                }),
          });
          const badView = await admin.createSemanticView({
            ...input,
            datasetId: bad.id,
          });
          assert.equal(
            (await admin.checkSemanticView(badView.id, sql ? context : {}))
              .status,
            "invalid",
          );
          const badQuery = {
            ...query,
            datasetId: bad.id,
            semantic: { viewId: badView.id, metrics: ["total"] },
          };
          const forbidden = (e: unknown) =>
            e instanceof ApiError && e.code === "SEMANTIC_GRAIN_VIOLATION";
          for (const variant of [
            badQuery,
            {
              ...badQuery,
              filters: [
                { field: "country", op: "eq" as const, value: "no-match" },
              ],
            },
            { ...badQuery, offset: 1000 },
            {
              ...badQuery,
              aggregateFilters: [
                { field: "total", op: "gt" as const, value: 1e12 },
              ],
            },
          ])
            await assert.rejects(
              admin.query({
                ...variant,
                ...(sql ? { identity: context.identity } : {}),
              }),
              forbidden,
            );
          const badDashboard = await admin.createDashboard({
            title: "Must reject",
            charts: [
              {
                id: "bad",
                title: "Bad revenue",
                type: "bar",
                x: "country",
                y: "total",
                query: badQuery,
              },
            ],
          });
          const badSession = await admin.createEmbed(badDashboard.id, {
            ...policy,
            ...(sql ? { identity: { [bad.id]: context.identity } } : {}),
          });
          const badViewer = createClient({
            baseUrl,
            token: badSession.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          await assert.rejects(
            badViewer.queryChart(badDashboard.id, "bad"),
            forbidden,
          );
          await assert.rejects(
            badViewer.exportChart(badDashboard.id, "bad"),
            forbidden,
          );
          const audit = await admin.listAudit();
          assert.ok(
            audit.events.some(
              (e) => e.action === "query.execute" && e.outcome === "failure",
            ),
          );
          assert.doesNotMatch(
            JSON.stringify(audit),
            /99999|guard-admin-private|SELECT id/,
          );
        } finally {
          server.close();
          await once(server, "close");
          await rm(dir, { recursive: true, force: true });
        }
      },
    );

test("guard decoder fails closed on missing/malformed flags and preserves a real NULL-valued row", () => {
  const keys = { violation: "v", present: "p" };
  const result = {
    columns: ["value", "v", "p"],
    rows: [{ value: null, v: 0, p: 1 }],
    rowCount: 1,
    truncated: false,
  };
  assert.deepEqual(unwrapGuardedResult(result, keys), {
    columns: ["value"],
    rows: [{ value: null }],
    rowCount: 1,
    truncated: false,
  });
  for (const bad of [
    { ...result, rows: [] },
    { ...result, columns: ["value"] },
    { ...result, rows: [{ value: null, v: 2, p: 1 }] },
    { ...result, rows: [{ value: null, v: 0, p: 3 }] },
  ])
    assert.throws(() => unwrapGuardedResult(bad, keys));
});

test("single-statement checks observe one source state and runtime queries recheck later source changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-grain-change-"));
  const source = join(dir, "source.sqlite");
  const db = new Database(source);
  db.exec(
    "CREATE TABLE orders(id INTEGER,amount INTEGER); INSERT INTO orders VALUES(1,10),(2,20)",
  );
  db.close();
  let mutateAfterRead = false,
    calls = 0;
  class ChangingSQLite extends SQLiteExecutor {
    override async executeStatement(
      ...args: Parameters<SQLiteExecutor["executeStatement"]>
    ) {
      calls++;
      const result = await super.executeStatement(...args);
      if (mutateAfterRead) {
        mutateAfterRead = false;
        const writer = new Database(source);
        writer.exec("INSERT INTO orders VALUES(1,1000)");
        writer.close();
      }
      return result;
    }
  }
  const server = await createServer(
    {
      port: 0,
      dataDir: join(dir, "state"),
      adminToken: "changing-grain-administrator-private",
      tokenSecret: "changing-grain-signature-private-key",
      connectionKey: Buffer.alloc(32, 2).toString("base64"),
    },
    { executor: new ChangingSQLite() },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const admin = createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      token: "changing-grain-administrator-private",
    });
    const connection = await admin.createConnection({
      name: "Local",
      connectionString: `sqlite://${source}`,
    });
    const dataset = await admin.createDataset({
      name: "Orders",
      connectionId: connection.id,
      schema: "main",
      table: "orders",
      columns: ["id", "amount"],
    });
    const view = await admin.createSemanticView({
      name: "Orders",
      datasetId: dataset.id,
      grain: { kind: "rows", keys: ["id"], enforce: true },
      dimensions: [],
      metrics: [
        {
          id: "total",
          label: "Revenue",
          kind: "aggregate",
          op: "sum",
          field: "amount",
        },
      ],
    });
    calls = 0;
    mutateAfterRead = true;
    const check = await admin.checkSemanticView(view.id);
    assert.equal(calls, 1);
    assert.equal(check.sourceRows, "2");
    assert.equal(check.duplicateKeyFound, false);
    assert.equal(check.consistency, "single-statement");
    calls = 0;
    await assert.rejects(
      admin.query({
        datasetId: dataset.id,
        semantic: { viewId: view.id, metrics: ["total"] },
      }),
      (e: unknown) =>
        e instanceof ApiError && e.code === "SEMANTIC_GRAIN_VIOLATION",
    );
    assert.equal(
      calls,
      1,
      "check and actual result must use exactly one source statement",
    );
    await admin.updateSemanticView(
      view.id,
      {
        name: "Legacy compatibility",
        datasetId: dataset.id,
        grain: { kind: "rows", keys: ["id"] },
        dimensions: [],
        metrics: [
          {
            id: "total",
            label: "Revenue",
            kind: "aggregate",
            op: "sum",
            field: "amount",
          },
        ],
      },
      {
        expectedVersion: (await admin.getAssetRevision("semanticView", view.id))
          .version,
      },
    );
    assert.equal(
      (
        await admin.query({
          datasetId: dataset.id,
          semantic: { viewId: view.id, metrics: ["total"] },
        })
      ).rows[0].total,
      1030,
    );
  } finally {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});

test("an adapter without statement execution retains explicit separate checks and refuses runtime enforcement", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-grain-fallback-")),
    source = join(dir, "source.sqlite");
  const db = new Database(source);
  db.exec(
    "CREATE TABLE orders(id INTEGER,amount INTEGER); INSERT INTO orders VALUES(1,10),(2,20)",
  );
  db.close();
  const native = new SQLiteExecutor();
  let executions = 0;
  const server = await createServer(
    {
      port: 0,
      dataDir: join(dir, "state"),
      adminToken: "fallback-grain-administrator-private",
      tokenSecret: "fallback-grain-signature-private-key",
      connectionKey: Buffer.alloc(32, 2).toString("base64"),
    },
    {
      executor: {
        validateConnection: (uri) => native.validateConnection(uri),
        validateQuery: (...args) => native.validateQuery(...args),
        test: (uri) => native.test(uri),
        catalog: (uri) => native.catalog(uri),
        execute: async (...args) => {
          executions++;
          return native.execute(...args);
        },
      },
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const admin = createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      token: "fallback-grain-administrator-private",
    });
    const connection = await admin.createConnection({
      name: "Fallback",
      connectionString: `sqlite://${source}`,
    });
    const dataset = await admin.createDataset({
      name: "Orders",
      connectionId: connection.id,
      schema: "main",
      table: "orders",
      columns: ["id", "amount"],
    });
    const view = await admin.createSemanticView({
      name: "Orders",
      datasetId: dataset.id,
      grain: { kind: "rows", keys: ["id"], enforce: true },
      dimensions: [],
      metrics: [
        {
          id: "total",
          label: "Revenue",
          kind: "aggregate",
          op: "sum",
          field: "amount",
        },
      ],
    });
    executions = 0;
    const check = await admin.checkSemanticView(view.id);
    assert.equal(executions, 2);
    assert.equal(check.consistency, "separate-read-queries");
    assert.equal(check.status, "valid");
    const query = {
      datasetId: dataset.id,
      semantic: { viewId: view.id, metrics: ["total"] },
    };
    const unsupported = (e: unknown) =>
      e instanceof ApiError && e.code === "SEMANTIC_GUARD_UNSUPPORTED";
    await assert.rejects(admin.validateQuery(query), unsupported);
    await assert.rejects(admin.query(query), unsupported);
    assert.equal(
      executions,
      2,
      "unsupported guarded execution must never fall back to unchecked reads",
    );
  } finally {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});
