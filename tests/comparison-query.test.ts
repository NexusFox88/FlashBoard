import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer, UpstreamExecutor } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { createClient, ApiError } from "@flash_board/client";
import {
  querySchema,
  queryOutputFields,
  type Query,
} from "@flash_board/schema";
const comparison: NonNullable<Query["comparison"]> = {
  range: {
    field: "occurred_at",
    type: "timestamp",
    timezone: "UTC",
    range: { kind: "relative", unit: "month", count: 1 },
  },
  baseline: "previous_period",
};
const measure = { field: "amount", op: "sum" as const, as: "revenue" };

test("comparison schemas expose unique bounded outputs and reject unsafe or unaligned requests", () => {
  const input: Query = { datasetId: "d", metrics: [measure], comparison };
  assert.deepEqual(queryOutputFields(input, []), [
    "revenue",
    "revenue__previous",
    "revenue__change",
    "revenue__change_rate",
  ]);
  for (const bad of [
    { ...input, metrics: [] },
    {
      ...input,
      timeDimensions: [{ field: "occurred_at", grain: "month", as: "month" }],
    },
    { ...input, metrics: [measure, { ...measure, as: "revenue__previous" }] },
    { ...input, metrics: [{ ...measure, as: "x".repeat(128) }] },
    {
      ...input,
      comparison: {
        ...comparison,
        range: {
          ...comparison.range,
          type: "date",
          range: { kind: "rolling", unit: "hour", count: 24 },
        },
      },
    },
    { ...input, comparison: { ...comparison, baseline: "unknown" } },
  ])
    assert.equal(querySchema.safeParse(bad).success, false);
});

for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  for (const extracted of engine === "sqlite" ? [false] : [false, true])
    test(
      `${engine}/${extracted ? "extracted" : "native"}: period comparison keeps scoped aggregates, ratios, groups and CSV consistent`,
      {
        skip:
          (engine === "postgres" && !process.env.TEST_DATABASE_URL) ||
          (extracted && !process.env.CONNECTOR_PYTHON),
      },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-compare-"));
        const file = join(dir, `data.${engine}`);
        const fixture = (await readFile("tests/fixture.sql", "utf8")).split(
          "-- Period comparison fixtures",
        )[1];
        if (engine === "sqlite") {
          const db = new Database(file);
          db.exec(fixture.replaceAll("TIMESTAMPTZ", "TEXT"));
          db.close();
        }
        if (engine === "duckdb") {
          const db = await DuckDBInstance.create(file);
          const c = await db.connect();
          await c.run(fixture);
          c.closeSync();
          db.closeSync();
        }
        const schema = engine === "postgres" ? "public" : "main";
        const dataDir = join(dir, "state");
        const server = await createServer(
          {
            dataDir,
            port: 0,
            sqlPython: process.env.SQL_PYTHON,
            adminToken: "comparison-private-fixture-admin-token",
            tokenSecret: "comparison-private-fixture-signing-key",
            connectionKey: Buffer.alloc(32, 9).toString("base64"),
          },
          {
            queryClock: () => Date.parse("2026-04-15T12:00:00Z"),
            ...(extracted
              ? {
                  executor: new UpstreamExecutor(
                    process.env.CONNECTOR_PYTHON!,
                    [schema],
                  ),
                }
              : {}),
          },
        );
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        const admin = createClient({
          baseUrl,
          token: "comparison-private-fixture-admin-token",
        });
        try {
          const connection = await admin.createConnection({
            name: "Comparison source",
            connectionString:
              engine === "postgres"
                ? process.env.TEST_DATABASE_URL!
                : `${engine}://${extracted ? "/" : ""}${file}`,
          });
          const dataset = await admin.createDataset({
            name: "Revenue",
            connectionId: connection.id,
            schema,
            table: "comparison_sales",
            columns: ["occurred_at", "amount", "segment", "tenant"],
          });
          const input: Query = {
            datasetId: dataset.id,
            comparison,
            dimensions: ["segment"],
            metrics: [measure, { op: "count", as: "orders" }],
            ratios: [
              { as: "aov", numerator: "revenue", denominator: "orders" },
            ],
            calculations: [
              {
                as: "double",
                op: "multiply",
                left: { metric: "revenue" },
                right: { value: 2 },
              },
            ],
            orderBy: [{ field: "segment", direction: "asc" }],
          };
          assert.equal((await admin.validateQuery(input)).valid, true);
          const dashboard = await admin.createDashboard({
            title: "Revenue comparison",
            filters: [{ field: "segment", label: "Segment", type: "text" }],
            charts: [
              { id: "revenue", title: "Revenue", type: "table", query: input },
              {
                id: "trend",
                title: "Trend",
                type: "line",
                x: "period",
                series: [
                  { field: "revenue", label: "Current" },
                  { field: "revenue__previous", label: "Previous" },
                ],
                query: {
                  ...input,
                  dimensions: [],
                  comparison: { ...comparison, timeAlignment: "position" },
                  timeDimensions: [
                    { field: "occurred_at", grain: "day", as: "period" },
                  ],
                  orderBy: [
                    { field: "period", direction: "asc", nulls: "last" },
                    {
                      field: "period__previous",
                      direction: "asc",
                      nulls: "last",
                    },
                  ],
                },
              },
            ],
          });
          const session = await admin.createEmbed(dashboard.id, {
            allowedOrigins: ["https://host.example"],
            rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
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
          const trend = await viewer.queryChart(dashboard.id, "trend");
          assert.equal(trend.comparison!.series!.alignment, "position");
          assert.deepEqual(
            trend.rows.map((row) => [
              row.period,
              row.period__previous,
              Number(row.revenue),
              row.revenue__previous === null
                ? null
                : Number(row.revenue__previous),
            ]),
            [
              ["2026-03-10T00:00:00Z", "2026-02-10T00:00:00Z", 150, 150],
              ["2026-03-11T00:00:00Z", "2026-02-11T00:00:00Z", 80, null],
            ],
          );
          const overlap = await admin.query({
            ...input,
            dimensions: [],
            timeDimensions: [
              { field: "occurred_at", grain: "day", as: "period" },
            ],
            comparison: {
              ...comparison,
              timeAlignment: "position",
              range: {
                ...comparison.range,
                range: {
                  kind: "absolute",
                  start: "2026-03-10",
                  end: "2026-03-12",
                },
              },
              baseline: {
                kind: "absolute",
                start: "2026-03-11",
                end: "2026-03-13",
              },
            },
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            orderBy: [{ field: "period", direction: "asc" }],
          });
          assert.deepEqual(
            overlap.rows.map((row) => [
              Number(row.revenue),
              row.revenue__previous === null
                ? null
                : Number(row.revenue__previous),
            ]),
            [
              [150, 80],
              [80, null],
            ],
          );
          const previousOnly = await admin.query({
            ...input,
            dimensions: [],
            timeDimensions: [
              { field: "occurred_at", grain: "day", as: "period" },
            ],
            comparison: {
              ...comparison,
              timeAlignment: "position",
              range: {
                ...comparison.range,
                range: {
                  kind: "instant",
                  start: "2026-04-01T00:00:00Z",
                  end: "2026-04-01T00:00:00Z",
                },
              },
              baseline: {
                kind: "absolute",
                start: "2026-03-10",
                end: "2026-03-12",
              },
            },
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            orderBy: [{ field: "period__previous", direction: "asc" }],
          });
          assert.deepEqual(
            previousOnly.rows.map((row) => [
              row.period,
              row.revenue,
              Number(row.revenue__previous),
              Number(row.orders),
            ]),
            [
              [null, null, 150, 0],
              [null, null, 80, 0],
            ],
          );
          const zonedSeries = await admin.query({
            ...input,
            dimensions: [],
            timeDimensions: [
              { field: "occurred_at", grain: "day", as: "period" },
            ],
            comparison: {
              ...comparison,
              timeAlignment: "position",
              range: { ...comparison.range, timezone: "America/New_York" },
            },
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            orderBy: [{ field: "period", direction: "asc" }],
          });
          assert.equal(zonedSeries.rows[0].period, "2026-03-10T04:00:00Z");
          assert.equal(
            zonedSeries.rows[0].period__previous,
            "2026-02-10T05:00:00Z",
          );
          assert.equal(Number(zonedSeries.rows[0].revenue), 150);
          const seriesCsv = await viewer.exportChart(dashboard.id, "trend");
          assert.ok(seriesCsv.content.includes('"period","period__previous"'));
          assert.ok(!seriesCsv.content.includes("99999"));
          const result = await viewer.queryChart(dashboard.id, "revenue");
          assert.equal(result.comparison!.mode, "previous_period");
          assert.equal(result.comparison!.current.startDate, "2026-03-01");
          assert.equal(result.comparison!.previous.startDate, "2026-02-01");
          assert.deepEqual(
            result.columns,
            queryOutputFields(input, dataset.columns),
          );
          const rows = Object.fromEntries(
            result.rows.map((row) => [row.segment, row]),
          );
          for (const [key, current, previous, change, rate] of [
            ["US", 200, 100, 100, 1],
            ["EU", 50, 100, -50, -0.5],
            ["NEG", -50, -100, 50, 0.5],
            ["ZERO", 0, 0, 0, null],
          ] as const) {
            assert.equal(Number(rows[key].revenue), current);
            assert.equal(Number(rows[key].revenue__previous), previous);
            assert.equal(Number(rows[key].revenue__change), change);
            assert.equal(
              rows[key].revenue__change_rate === null
                ? null
                : Number(rows[key].revenue__change_rate),
              rate,
            );
            assert.equal(Number(rows[key].double__change), change * 2);
          }
          assert.equal(rows.NEW.revenue__previous, null);
          assert.equal(rows.NEW.revenue__change, null);
          assert.equal(Number(rows.NEW.orders__previous), 0);
          assert.equal(rows.LOST.revenue, null);
          assert.equal(rows.LOST.revenue__change_rate, null);
          assert.equal(Number(rows.LOST.orders), 0);
          assert.equal(rows.NULL.revenue, null);
          assert.equal(rows.NULL.revenue__change, null);
          assert.equal(Number(rows.US.aov), 100);
          assert.equal(Number(rows.US.aov__previous), 100);
          assert.equal(Number(rows.US.aov__change), 0);
          const csv = await viewer.exportChart(dashboard.id, "revenue", [
            { field: "segment", op: "eq", value: "US" },
          ]);
          assert.equal(csv.rowCount, 1);
          assert.ok(csv.content.includes('"revenue__change_rate"'));
          assert.ok(!csv.content.includes("99999"));
          const request = await fetch(
            `${baseUrl}/api/dashboards/${dashboard.id}/charts/revenue/query`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${session.token}`,
                Origin: "https://host.example",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                comparison: { ...comparison, baseline: "previous_year" },
              }),
            },
          );
          assert.equal(request.status, 400);
          const total = await admin.query({
            ...input,
            dimensions: [],
            orderBy: [],
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
          assert.equal(Number(total.rows[0].revenue), 230);
          assert.equal(Number(total.rows[0].revenue__previous), 150);
          assert.equal(Number(total.rows[0].revenue__change), 80);
          assert.equal(Number(total.rows[0].aov__previous), 25);
          assert.ok(Math.abs(Number(total.rows[0].aov) - 230 / 7) < 1e-9);
          const selected = await admin.query({
            ...input,
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            aggregateFilters: [
              { field: "revenue__change", op: "gt", value: 0 },
            ],
            orderBy: [{ field: "revenue__change", direction: "desc" }],
            limit: 1,
          });
          assert.equal(selected.rows[0].segment, "US");
          assert.equal(selected.truncated, true);
          const custom = await admin.query({
            datasetId: dataset.id,
            comparison: {
              ...comparison,
              baseline: {
                kind: "absolute",
                start: "2026-02-01",
                end: "2026-03-01",
              },
            },
            filters: [
              { field: "tenant", op: "eq", value: "alpha" },
              { field: "segment", op: "eq", value: "US" },
            ],
            metrics: [
              { op: "avg", field: "amount", as: "average" },
              { op: "min", field: "amount", as: "low" },
              { op: "max", field: "amount", as: "high" },
              { op: "count_distinct", field: "amount", as: "unique" },
              {
                op: "sum",
                field: "amount",
                as: "large",
                where: { field: "amount", op: "gt", value: 90 },
              },
            ],
          });
          assert.equal(custom.comparison!.mode, "custom");
          for (const [name, current, previous] of [
            ["average", 100, 100],
            ["low", 80, 100],
            ["high", 120, 100],
            ["unique", 2, 1],
            ["large", 120, 100],
          ] as const) {
            assert.equal(Number(custom.rows[0][name]), current);
            assert.equal(Number(custom.rows[0][`${name}__previous`]), previous);
            assert.equal(
              Number(custom.rows[0][`${name}__change`]),
              current - previous,
            );
          }
          const year = await admin.query({
            ...input,
            comparison: { ...comparison, baseline: "previous_year" },
            filters: [
              { field: "tenant", op: "eq", value: "alpha" },
              { field: "segment", op: "eq", value: "US" },
            ],
          });
          assert.equal(Number(year.rows[0].revenue__previous), 50);
          assert.equal(Number(year.rows[0].revenue__change_rate), 3);
          const clipped = await admin.query({
            ...input,
            timeRange: {
              ...comparison.range,
              range: {
                kind: "absolute",
                start: "2026-03-01",
                end: "2026-04-01",
              },
            },
            filters: [
              { field: "tenant", op: "eq", value: "alpha" },
              { field: "segment", op: "eq", value: "US" },
            ],
          });
          assert.equal(
            clipped.rows[0].revenue__previous,
            null,
            "fixed restrictions apply equally to both periods",
          );
          await assert.rejects(
            admin.updateDataset(
              dataset.id,
              {
                name: "Missing comparison field",
                connectionId: connection.id,
                schema,
                table: "comparison_sales",
                columns: ["amount", "segment", "tenant"],
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("dataset", dataset.id)
                ).version,
              },
            ),
            (error: unknown) =>
              error instanceof ApiError && error.code === "DATASET_IN_USE",
          );
          const view = await admin.createSemanticView({
            name: "Revenue metrics",
            datasetId: dataset.id,
            grain: { kind: "rows", keys: ["occurred_at", "segment", "tenant"] },
            dimensions: [
              { field: "occurred_at", label: "When", type: "timestamp" },
              { field: "segment", label: "Segment", type: "string" },
            ],
            time: { field: "occurred_at", timezone: "UTC", grains: ["month"] },
            metrics: [
              {
                id: "revenue",
                label: "Revenue",
                kind: "aggregate",
                field: "amount",
                op: "sum",
                format: { style: "currency", currency: "USD", precision: 2 },
              },
              { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
              {
                id: "aov",
                label: "Average",
                kind: "ratio",
                numerator: "revenue",
                denominator: "orders",
                format: { style: "currency", currency: "USD", precision: 2 },
              },
            ],
          });
          const semantic = await admin.query({
            datasetId: dataset.id,
            semantic: { viewId: view.id, metrics: ["aov"] },
            comparison,
            filters: [{ field: "segment", op: "eq", value: "US" }],
            identity: undefined,
          });
          assert.deepEqual(semantic.columns, [
            "aov",
            "aov__previous",
            "aov__change",
            "aov__change_rate",
          ]);
          assert.deepEqual(semantic.formats?.aov__previous, {
            style: "currency",
            currency: "USD",
            precision: 2,
          });
          assert.deepEqual(semantic.formats?.aov__change_rate, {
            style: "percent",
            precision: 2,
          });
          const controlled = await admin.createDashboard({
            title: "Editable comparison",
            dateFilters: [
              {
                id: "period",
                label: "Period",
                defaultRange: comparison.range.range,
                comparison: { baseline: "previous_period" },
                targets: [
                  { chartId: "total", field: "occurred_at", type: "timestamp" },
                  { chartId: "fixed", field: "occurred_at", type: "timestamp" },
                ],
              },
            ],
            charts: [
              {
                id: "total",
                title: "Total",
                type: "metric",
                query: {
                  datasetId: dataset.id,
                  semantic: { viewId: view.id, metrics: ["revenue"] },
                  comparison,
                },
              },
              {
                id: "fixed",
                title: "Fixed March limit",
                type: "metric",
                query: {
                  datasetId: dataset.id,
                  metrics: [measure],
                  comparison,
                  timeRange: {
                    ...comparison.range,
                    range: {
                      kind: "absolute",
                      start: "2026-03-01",
                      end: "2026-04-01",
                    },
                  },
                },
              },
            ],
          });
          const controlledSession = await admin.createEmbed(controlled.id, {
            allowedOrigins: ["https://host.example"],
            rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
          const controlledViewer = createClient({
            baseUrl,
            token: controlledSession.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          const defaultResult = await controlledViewer.queryChart(
            controlled.id,
            "total",
          );
          assert.equal(Number(defaultResult.rows[0].revenue), 230);
          assert.equal(Number(defaultResult.rows[0].revenue__previous), 150);
          const selection = {
            period: {
              kind: "comparison" as const,
              range: {
                kind: "absolute" as const,
                start: "2026-02-01",
                end: "2026-03-01",
              },
              baseline: {
                kind: "absolute" as const,
                start: "2026-03-01",
                end: "2026-04-01",
              },
            },
          };
          const swapped = await controlledViewer.queryChart(
            controlled.id,
            "total",
            [],
            { dateFilters: selection },
          );
          assert.equal(Number(swapped.rows[0].revenue), 150);
          assert.equal(Number(swapped.rows[0].revenue__previous), 230);
          assert.equal(Number(swapped.rows[0].revenue__change), -80);
          const fixed = await controlledViewer.queryChart(
            controlled.id,
            "fixed",
            [],
            { dateFilters: selection },
          );
          assert.equal(fixed.rows[0].revenue, null);
          assert.equal(Number(fixed.rows[0].revenue__previous), 230);
          const yearly = await controlledViewer.queryChart(
            controlled.id,
            "total",
            [],
            {
              dateFilters: {
                period: {
                  kind: "comparison",
                  range: {
                    kind: "absolute",
                    start: "2026-03-01",
                    end: "2026-04-01",
                  },
                  baseline: "previous_year",
                },
              },
            },
          );
          assert.equal(Number(yearly.rows[0].revenue__previous), 75);
          for (const value of [
            null,
            {
              kind: "absolute" as const,
              start: "2026-02-01",
              end: "2026-03-01",
            },
          ])
            await assert.rejects(
              () =>
                controlledViewer.queryChart(controlled.id, "total", [], {
                  dateFilters: { period: value },
                }),
              (e: unknown) =>
                e instanceof ApiError && e.code === "INVALID_DATE_FILTER",
            );
          const csvControl = await controlledViewer.exportChart(
            controlled.id,
            "total",
            [],
            { dateFilters: selection },
          );
          assert.deepEqual(
            csvControl.content
              .split("\r\n")[1]
              .slice(1, -1)
              .split('","')
              .slice(0, 3)
              .map((value) => Number(value.replace(/^'/, ""))),
            [150, 230, -80],
          );
          assert.ok(!csvControl.content.includes("99999"));
          const controlSnapshot = await readMetadataSnapshot(dataDir);
          assert.throws(() =>
            parseMetadata({ ...controlSnapshot, schemaVersion: 16 }),
          );
          await assert.rejects(
            admin.updateDataset(
              dataset.id,
              {
                name: "Broken",
                connectionId: connection.id,
                schema,
                table: "comparison_sales",
                columns: ["amount", "segment", "tenant"],
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("dataset", dataset.id)
                ).version,
              },
            ),
            (error: unknown) =>
              error instanceof ApiError &&
              error.code === "SEMANTIC_FIELD_MISSING",
          );
          const snapshot = await readMetadataSnapshot(dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.equal(snapshot.schemaVersion, 26);
          assert.throws(() =>
            parseMetadata({ ...snapshot, schemaVersion: 13 }),
          );
          if (engine !== "sqlite") {
            const precise = await admin.createDataset({
              name: "Precise",
              connectionId: connection.id,
              schema,
              table: "comparison_precision",
              columns: ["occurred_at", "amount", "tenant"],
            });
            const value = await admin.query({
              datasetId: precise.id,
              metrics: [measure],
              comparison,
              filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            });
            assert.equal(Number(value.rows[0].revenue__change), 0.01);
          }
          if (!extracted && process.env.SQL_PYTHON) {
            const sql = await admin.createDataset({
              name: "SQL comparison",
              connectionId: connection.id,
              columns: ["occurred_at", "amount", "segment"],
              sql: {
                text: `SELECT occurred_at,amount,segment FROM ${schema}.comparison_sales WHERE tenant=:tenant`,
                parameters: [
                  { name: "tenant", source: "identity", type: "string" },
                ],
              },
              validation: { identity: { tenant: "alpha" } },
            });
            const sqlTrend = await admin.query({
              datasetId: sql.id,
              metrics: [measure],
              timeDimensions: [
                { field: "occurred_at", grain: "day", as: "period" },
              ],
              comparison: { ...comparison, timeAlignment: "position" },
              identity: { tenant: "alpha" },
              orderBy: [{ field: "period", direction: "asc" }],
            });
            assert.deepEqual(
              sqlTrend.rows.map((row) => Number(row.revenue)),
              [150, 80],
            );
            const q = {
              ...input,
              datasetId: sql.id,
              dimensions: [],
              orderBy: [],
            };
            const result = await admin.query({
              ...q,
              identity: { tenant: "alpha" },
            });
            assert.equal(Number(result.rows[0].revenue__change), 80);
            await assert.rejects(
              admin.query(q),
              (e: unknown) =>
                e instanceof ApiError && e.code === "SQL_PARAMETER_REQUIRED",
            );
          }
        } finally {
          await new Promise<void>((done) => server.close(() => done()));
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
