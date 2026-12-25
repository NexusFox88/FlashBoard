import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createClient, ApiError } from "@flash_board/client";
import {
  dashboardInputSchema,
  chartQueryInputSchema,
  resolveChartDrill,
  type Chart,
  type DashboardInput,
} from "@flash_board/schema";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";

const chart: Chart = {
  id: "revenue",
  title: "Revenue",
  type: "bar",
  x: "country",
  y: "total",
  query: {
    datasetId: "source",
    dimensions: ["country"],
    metrics: [{ op: "sum", field: "amount", as: "total" }],
    filters: [{ field: "status", op: "eq", value: "paid" }],
    orderBy: [{ field: "country", direction: "asc" }],
  },
  drilldown: {
    dimensions: ["industry", "product"],
    details: {
      columns: ["id", "amount"],
      orderBy: [{ field: "id", direction: "asc" }],
      limit: 1,
    },
  },
};
test("comparison paths use the exact paired interval and reject out-of-range or mixed period requests", () => {
  const compared: Chart = {
    ...chart,
    x: "period",
    query: {
      ...chart.query,
      dimensions: undefined,
      orderBy: [{ field: "period__previous", direction: "asc" }],
      timeDimensions: [{ field: "day", grain: "month", as: "period" }],
      comparison: {
        timeAlignment: "position",
        range: {
          field: "day",
          type: "date",
          range: { kind: "absolute", start: "2024-02-12", end: "2024-03-03" },
        },
        baseline: { kind: "absolute", start: "2023-02-10", end: "2023-03-01" },
      },
    },
    drilldown: {
      ...chart.drilldown!,
      time: { type: "date", grains: ["day"] },
      dimensions: ["industry"],
    },
  };
  const saved = dashboardInputSchema.parse({
    title: "Compare",
    charts: [compared],
  }).charts[0];
  const day = resolveChartDrill(saved, { values: ["2024-02-01"] }).query;
  assert.deepEqual(day.comparison?.range.range, {
    kind: "absolute",
    start: "2024-02-12",
    end: "2024-03-01",
  });
  const category = resolveChartDrill(saved, {
    values: ["2024-02-01", "2024-02-29"],
  }).query;
  assert.deepEqual(category.comparison?.baseline, {
    kind: "absolute",
    start: "2023-02-27",
    end: "2023-02-28",
  });
  assert.equal(category.comparison?.timeAlignment, undefined);
  assert.deepEqual(category.dimensions, ["industry"]);
  const details = resolveChartDrill(saved, {
    values: ["2023-02-01", "2023-02-27", "Retail"],
    previousBuckets: [0, 1],
    details: true,
    period: "previous",
  });
  assert.deepEqual(
    details.query.timeRanges?.[0].range,
    category.comparison?.baseline,
  );
  assert.equal(details.query.comparison, undefined);
  assert.deepEqual(details.query.filters?.at(-1), {
    field: "industry",
    op: "eq",
    value: "Retail",
  });
  assert.throws(() =>
    resolveChartDrill(saved, { values: ["2024-02-01", "2024-02-11"] }),
  );
  assert.throws(() =>
    resolveChartDrill(saved, {
      values: ["2024-03-01"],
      details: true,
      period: "previous",
    }),
  );
  assert.throws(() =>
    resolveChartDrill(saved, { values: ["2024-02-01"], previousBuckets: [1] }),
  );
  assert.throws(() =>
    resolveChartDrill(chart, { values: [], details: true, period: "previous" }),
  );
  const byCategory = {
    ...chart,
    query: {
      ...chart.query,
      comparison: { ...saved.query.comparison!, timeAlignment: undefined },
    },
  };
  assert.deepEqual(
    resolveChartDrill(byCategory, {
      values: ["US"],
      details: true,
      period: "previous",
    }).query.timeRanges?.[0].range,
    saved.query.comparison?.baseline,
  );
});

test("drill contracts expose only declared stages and reject undefined query transformations", () => {
  const saved = dashboardInputSchema.parse({ title: "Drill", charts: [chart] })
    .charts[0];
  const next = resolveChartDrill(saved, { values: ["US"] });
  assert.deepEqual(next.query.dimensions, ["industry"]);
  assert.deepEqual(next.query.filters, [
    { field: "status", op: "eq", value: "paid" },
    { field: "country", op: "eq", value: "US" },
  ]);
  assert.deepEqual(next.query.orderBy, [
    { field: "industry", direction: "asc" },
  ]);
  assert.deepEqual(saved.query.dimensions, ["country"]);
  assert.throws(() =>
    resolveChartDrill(saved, { values: ["US", "Retail", "a"] }),
  );
  assert.throws(() =>
    resolveChartDrill({ ...saved, drilldown: undefined }, { values: [] }),
  );
  for (const bad of [
    { ...saved, drilldown: { dimensions: ["country"] } },
    {
      ...saved,
      drilldown: {
        dimensions: [],
        details: {
          columns: ["id"],
          orderBy: [{ field: "hidden", direction: "asc" }],
        },
      },
    },
    {
      ...saved,
      query: {
        ...saved.query,
        aggregateFilters: [{ field: "total", op: "gt", value: 10 }],
      },
    },
    {
      ...saved,
      query: {
        ...saved.query,
        timeDimensions: [{ field: "day", grain: "month", as: "month" }],
      },
    },
  ])
    assert.equal(
      dashboardInputSchema.safeParse({ title: "Drill", charts: [bad] }).success,
      false,
    );
  for (const drill of [
    { values: [{ sql: "evil" }] },
    { values: [], columns: ["hidden"] },
    { values: Array(12).fill("x") },
  ])
    assert.equal(chartQueryInputSchema.safeParse({ drill }).success, false);
});

for (const engine of ["sqlite", "duckdb"] as const)
  for (const sql of [false, true])
    test(
      `${engine}/${sql ? "sql" : "table"}: declared drill, semantic source restrictions, scoped details, paging, CSV and restart`,
      { skip: sql && !process.env.SQL_PYTHON },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-drill-"));
        const source = join(dir, `source.${engine}`);
        const fixture =
          "CREATE TABLE orders(id INTEGER,tenant TEXT,country TEXT,industry TEXT,product TEXT,amount INTEGER,status TEXT); INSERT INTO orders VALUES(1,'alpha','US','Retail','a',10,'paid'),(2,'alpha','US','Retail','b',20,'paid'),(3,'alpha','US','Tech','c',30,'paid'),(4,'alpha','CN','Retail','d',40,'paid'),(5,'alpha','US',NULL,'e',5,'paid'),(6,'alpha','US','Retail','a',900,'refunded'),(1,'beta','US','Retail','a',99999,'paid');";
        if (engine === "sqlite") {
          const db = new Database(source);
          db.exec(fixture);
          db.close();
        } else {
          const db = await DuckDBInstance.create(source);
          const c = await db.connect();
          await c.run(fixture);
          c.closeSync();
          db.closeSync();
        }
        const config = {
          port: 0,
          dataDir: join(dir, "state"),
          metadataBackend: sql ? ("sqlite" as const) : ("json" as const),
          sqlPython: process.env.SQL_PYTHON,
          adminToken: "drill-administrator-private-token-32",
          tokenSecret: "drill-signature-private-secret-32",
          connectionKey: Buffer.alloc(32, 6).toString("base64"),
        };
        let server = await createServer(config);
        const start = async () => {
          server.listen(0, "127.0.0.1");
          await once(server, "listening");
          return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        };
        const stop = async () => {
          server.close();
          await once(server, "close");
        };
        let baseUrl = await start();
        const denied = (code: string) => (e: unknown) =>
          e instanceof ApiError && e.code === code;
        try {
          const admin = createClient({ baseUrl, token: config.adminToken });
          const connection = await admin.createConnection({
            name: engine,
            connectionString: `${engine}://${source}`,
          });
          const ds = await admin.createDataset({
            name: "Orders",
            connectionId: connection.id,
            columns: [
              "id",
              "tenant",
              "country",
              "industry",
              "product",
              "amount",
              "status",
            ],
            ...(sql
              ? {
                  sql: {
                    text: "SELECT id,tenant,country,industry,product,amount,status FROM orders WHERE tenant=:tenant",
                    parameters: [
                      {
                        name: "tenant",
                        type: "string" as const,
                        source: "identity" as const,
                      },
                    ],
                  },
                  validation: { identity: { tenant: "alpha" } },
                }
              : { schema: "main", table: "orders" }),
          });
          const view = await admin.createSemanticView({
            name: "Paid orders",
            datasetId: ds.id,
            grain: { kind: "rows", keys: ["tenant", "id"] },
            dimensions: ["country", "industry", "product"].map((field) => ({
              field,
              label: field,
              type: "string" as const,
              filterable: true,
            })),
            where: { field: "status", op: "eq", value: "paid" },
            metrics: [
              {
                id: "total",
                label: "Revenue",
                kind: "aggregate",
                op: "sum",
                field: "amount",
                format: { style: "currency", currency: "USD" },
              },
            ],
          });
          const input: DashboardInput = {
            title: "Drill",
            filters: [
              {
                field: "market",
                label: "Market",
                type: "text",
                targets: [{ chartId: "revenue", field: "country" }],
              },
            ],
            charts: [
              {
                ...chart,
                query: {
                  datasetId: ds.id,
                  dimensions: ["country"],
                  semantic: { viewId: view.id, metrics: ["total"] },
                  filters: [{ field: "country", op: "neq", value: "DE" }],
                  orderBy: [{ field: "country", direction: "asc" }],
                },
                drilldown: {
                  dimensions: ["industry", "product"],
                  details: {
                    columns: ["id", "country", "industry", "product", "amount"],
                    orderBy: [{ field: "id", direction: "asc" }],
                    limit: 1,
                  },
                },
              },
            ],
          };
          await assert.rejects(
            admin.createDashboard({
              ...input,
              charts: [
                { ...input.charts[0], drilldown: { dimensions: ["hidden"] } },
              ],
            }),
            denied("INVALID_DRILL"),
          );
          const dashboard = await admin.createDashboard(input);
          const session = await admin.createEmbed(dashboard.id, {
            allowedOrigins: ["https://renderer.example"],
            ...(sql
              ? { identity: { [ds.id]: { tenant: "alpha" } } }
              : {
                  rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
                }),
          });
          const viewer = () =>
            createClient({
              baseUrl,
              token: session.token,
              fetch: (url, init) =>
                fetch(url, {
                  ...init,
                  headers: {
                    ...init?.headers,
                    Origin: "https://renderer.example",
                  },
                }),
            });
          const query = async (
            values: (string | number | boolean | null)[],
            details = false,
            page = 0,
          ) =>
            viewer().queryChart(dashboard.id, "revenue", [], {
              drill: { values, details },
              page,
            });
          const first = await query(["US"]);
          assert.deepEqual(first.columns, ["industry", "total"]);
          assert.deepEqual(
            first.rows
              .map((row) => [row.industry, Number(row.total)])
              .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
            [
              [null, 5],
              ["Retail", 30],
              ["Tech", 30],
            ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
          );
          assert.equal(first.formats?.total.style, "currency");
          assert.deepEqual(
            (await query(["US", "Retail"])).rows.map((r) => [
              r.product,
              Number(r.total),
            ]),
            [
              ["a", 10],
              ["b", 20],
            ],
          );
          assert.deepEqual(
            (await query(["US", null])).rows.map((r) => [
              r.product,
              Number(r.total),
            ]),
            [["e", 5]],
          );
          const rows = await query(["US", "Retail"], true);
          assert.deepEqual(rows.columns, [
            "id",
            "country",
            "industry",
            "product",
            "amount",
          ]);
          assert.equal(rows.formats, undefined);
          assert.deepEqual(
            rows.rows.map((r) => [Number(r.id), Number(r.amount)]),
            [[1, 10]],
          );
          assert.equal(rows.truncated, true);
          assert.deepEqual(
            (await query(["US", "Retail"], true, 1)).rows.map((r) => [
              Number(r.id),
              Number(r.amount),
            ]),
            [[2, 20]],
          );
          assert.equal(
            (await query(["US", "Retail", "a"], true)).rows.length,
            1,
          );
          const csv = await viewer().exportChart(dashboard.id, "revenue", [], {
            drill: { values: ["US", "Retail"], details: true },
            page: 1,
          });
          assert.ok(csv.content.includes('"2","US","Retail","b","20"'));
          assert.ok(!csv.content.includes("99999"));
          assert.equal((await query(["US' OR 1=1 --"], true)).rows.length, 0);
          const filtered = await viewer().queryChart(
            dashboard.id,
            "revenue",
            [{ field: "market", op: "eq", value: "CN" }],
            { drill: { values: ["US"], details: true } },
          );
          assert.equal(filtered.rows.length, 0);
          await assert.rejects(
            query(["US", "Retail", "a"]),
            denied("INVALID_DRILL"),
          );
          await assert.rejects(
            viewer().queryChart(dashboard.id, "revenue", [], {
              drill: { values: [], columns: ["tenant"] } as never,
            }),
            denied("VALIDATION_ERROR"),
          );
          await assert.rejects(
            admin.updateSemanticView(
              view.id,
              {
                name: view.name,
                datasetId: view.datasetId,
                grain: view.grain,
                where: view.where,
                metrics: view.metrics,
                dimensions: view.dimensions.map((d) =>
                  d.field === "product" ? { ...d, filterable: false } : d,
                ),
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("semanticView", view.id)
                ).version,
              },
            ),
          );
          await stop();
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.equal(snapshot.schemaVersion, 26);
          assert.throws(() =>
            parseMetadata({ ...snapshot, schemaVersion: 18 }),
          );
          const broken = structuredClone(snapshot);
          broken.datasets[0].columns = broken.datasets[0].columns.filter(
            (c) => c !== "product",
          );
          assert.throws(() => parseMetadata(broken));
          server = await createServer(config);
          baseUrl = await start();
          assert.equal(
            Number((await query(["US", "Retail"], true, 1)).rows[0].amount),
            20,
          );
        } finally {
          if (server.listening) await stop();
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
