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
import { createClient } from "@flash_board/client";
import {
  querySchema,
  resolveQuerySeries,
  type Query,
} from "@flash_board/schema";
const range: NonNullable<Query["timeRange"]> = {
  field: "occurred_at",
  type: "timestamp",
  range: { kind: "absolute", start: "2026-03-01", end: "2026-03-06" },
};
const base: Query = {
  datasetId: "d",
  timeSeries: { fill: "calendar" },
  timeRange: range,
  timeDimensions: [{ field: "occurred_at", grain: "day", as: "day" }],
  metrics: [
    { op: "sum", field: "amount", as: "revenue" },
    { op: "count", as: "orders" },
  ],
  ratios: [{ as: "aov", numerator: "revenue", denominator: "orders" }],
  orderBy: [{ field: "day", direction: "asc" }],
};
test("calendar filling requires a bounded matching calendar and unique flag fields", () => {
  assert.equal(resolveQuerySeries(querySchema.parse(base))!.length, 5);
  for (const bad of [
    { ...base, timeRange: undefined },
    { ...base, timeDimensions: [] },
    { ...base, metrics: [] },
    { ...base, timeDimensions: [{ field: "other", grain: "day", as: "day" }] },
    { ...base, metrics: [{ op: "count", as: "day__missing" }], ratios: [] },
  ])
    assert.equal(querySchema.safeParse(bad).success, false);
  assert.throws(
    () =>
      resolveQuerySeries({
        ...base,
        timeRange: {
          ...range,
          range: { kind: "absolute", start: "2020-01-01", end: "2026-01-01" },
        },
      }),
    /too many/,
  );
});
for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  for (const extracted of engine === "sqlite" ? [false] : [false, true])
    test(
      `${engine}/${extracted ? "extracted" : "native"}: calendar fill preserves scoped groups, NULLs, zero, comparison and CSV`,
      {
        skip:
          (engine === "postgres" && !process.env.TEST_DATABASE_URL) ||
          (extracted && !process.env.CONNECTOR_PYTHON),
      },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-calendar-"));
        const file = join(dir, `data.${engine}`);
        const fixture = (await readFile("tests/fixture.sql", "utf8")).split(
          "-- Calendar fill fixtures",
        )[1];
        if (engine === "sqlite") {
          const db = new Database(file);
          db.exec(fixture.replaceAll("TIMESTAMPTZ", "TEXT"));
          db.close();
        }
        if (engine === "duckdb") {
          const db = await DuckDBInstance.create(file),
            c = await db.connect();
          await c.run(fixture);
          c.closeSync();
          db.closeSync();
        }
        const schema = engine === "postgres" ? "public" : "main",
          dataDir = join(dir, "state");
        const server = await createServer(
          {
            dataDir,
            port: 0,
            adminToken: "calendar-private-fixture-admin-token",
            tokenSecret: "calendar-private-fixture-signing-key",
            connectionKey: Buffer.alloc(32, 7).toString("base64"),
            sqlPython: process.env.SQL_PYTHON,
          },
          extracted
            ? {
                executor: new UpstreamExecutor(process.env.CONNECTOR_PYTHON!, [
                  schema,
                ]),
              }
            : {},
        );
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        const admin = createClient({
          baseUrl,
          token: "calendar-private-fixture-admin-token",
        });
        try {
          const connection = await admin.createConnection({
            name: "Calendar source",
            connectionString:
              engine === "postgres"
                ? process.env.TEST_DATABASE_URL!
                : `${engine}://${extracted ? "/" : ""}${file}`,
          });
          const dataset = await admin.createDataset({
            name: "Calendar",
            connectionId: connection.id,
            schema,
            table: "calendar_sales",
            columns: ["occurred_at", "amount", "segment", "tenant"],
          });
          const query = { ...base, datasetId: dataset.id };
          const dashboard = await admin.createDashboard({
            title: "Filled trends",
            charts: [
              {
                id: "total",
                title: "Total",
                type: "line",
                x: "day",
                y: "revenue",
                query,
              },
              {
                id: "groups",
                title: "Groups",
                type: "table",
                query: {
                  ...query,
                  dimensions: ["segment"],
                  orderBy: [
                    { field: "segment", direction: "asc", nulls: "first" },
                    { field: "day", direction: "asc" },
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
          const result = await viewer.queryChart(dashboard.id, "total");
          assert.deepEqual(result.columns, [
            "day",
            "revenue",
            "orders",
            "aov",
            "day__missing",
          ]);
          assert.deepEqual(
            result.rows.map((r) => [
              r.revenue === null ? null : Number(r.revenue),
              Number(r.orders),
              r.day__missing,
            ]),
            [
              [10, 1, false],
              [7, 1, false],
              [0, 1, false],
              [null, 1, false],
              [null, 0, true],
            ],
          );
          assert.equal(result.timeSeries!.missingField, "day__missing");
          const windowQuery: Query = {
            ...query,
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            windowMetrics: [
              { op: "running_sum", field: "revenue", as: "cumulative" },
              {
                op: "moving_average",
                field: "revenue",
                as: "average",
                periods: 2,
              },
              {
                op: "moving_average",
                field: "revenue",
                as: "complete_average",
                periods: 2,
                minPeriods: 2,
              },
              { op: "running_sum", field: "orders", as: "cumulative_orders" },
              {
                op: "moving_average",
                field: "aov",
                as: "average_aov",
                periods: 2,
              },
            ],
          };
          const windows = await admin.query(windowQuery);
          assert.deepEqual(
            windows.rows.map((r) => Number(r.cumulative)),
            [10, 17, 17, 17, 17],
          );
          assert.deepEqual(
            windows.rows.map((r) => Number(r.cumulative_orders)),
            [1, 2, 3, 4, 4],
          );
          assert.deepEqual(
            windows.rows.map((r) =>
              r.average === null ? null : Number(r.average),
            ),
            [10, 8.5, 3.5, 0, null],
          );
          assert.deepEqual(
            windows.rows.map((r) =>
              r.complete_average === null ? null : Number(r.complete_average),
            ),
            [null, 8.5, 3.5, null, null],
          );
          assert.deepEqual(
            windows.rows.map((r) =>
              r.average_aov === null ? null : Number(r.average_aov),
            ),
            [10, 8.5, 3.5, 0, null],
          );
          const windowPage = await admin.query({
            ...windowQuery,
            offset: 2,
            limit: 1,
          });
          assert.equal(Number(windowPage.rows[0].cumulative), 17);
          assert.equal(Number(windowPage.rows[0].average), 3.5);
          const filteredWindows = await admin.query({
            ...windowQuery,
            aggregateFilters: [{ field: "revenue", op: "eq", value: 0 }],
          });
          assert.equal(filteredWindows.rows.length, 1);
          assert.equal(Number(filteredWindows.rows[0].average), 3.5);
          const reversed = await admin.query({
            ...windowQuery,
            orderBy: [{ field: "day", direction: "desc" }],
          });
          assert.equal(Number(reversed.rows[0].cumulative), 17);
          const groupedWindows = await admin.query({
            ...windowQuery,
            dimensions: ["segment"],
          });
          assert.ok(
            groupedWindows.rows
              .filter((r) => r.segment === "US")
              .every((r) => Number(r.cumulative) === 10),
          );
          const nullGroup = groupedWindows.rows.filter(
            (r) => r.segment === null,
          );
          assert.equal(nullGroup[0].cumulative, null);
          assert.equal(Number(nullGroup[1].cumulative), 7);
          const comparedWindows = await admin.query({
            ...windowQuery,
            timeRange: undefined,
            comparison: {
              range,
              baseline: {
                kind: "absolute",
                start: "2026-02-01",
                end: "2026-02-06",
              },
              timeAlignment: "position",
            },
          });
          assert.deepEqual(
            comparedWindows.rows.map((r) => Number(r.cumulative__previous)),
            [2, 5, 5, 5, 5],
          );
          assert.deepEqual(
            comparedWindows.rows.map((r) => Number(r.cumulative__change)),
            [8, 12, 12, 12, 12],
          );
          assert.equal(comparedWindows.rows[4].average__previous, null);
          const shorterBaseline = await admin.query({
            ...windowQuery,
            timeRange: undefined,
            comparison: {
              range,
              baseline: {
                kind: "absolute",
                start: "2026-02-01",
                end: "2026-02-03",
              },
              timeAlignment: "position",
            },
          });
          assert.equal(Number(shorterBaseline.rows[1].cumulative__previous), 5);
          assert.equal(shorterBaseline.rows[2].day__previous, null);
          assert.equal(shorterBaseline.rows[2].cumulative__previous, null);
          assert.equal(shorterBaseline.rows[2].cumulative__change, null);
          const groups = await viewer.queryChart(dashboard.id, "groups");
          assert.equal(groups.rows.length, 10);
          assert.deepEqual(
            [...new Set(groups.rows.map((r) => r.segment))],
            [null, "US"],
          );
          const us = groups.rows.filter((r) => r.segment === "US");
          assert.deepEqual(
            us.map((r) => r.day__missing),
            [false, true, false, false, true],
          );
          assert.equal(us[2].aov === 0 || Number(us[2].aov) === 0, true);
          assert.equal(us[4].aov, null);
          const missing = await admin.query({
            ...query,
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            aggregateFilters: [
              { field: "day__missing", op: "eq", value: true },
            ],
          });
          assert.equal(missing.rows.length, 1);
          assert.equal(missing.rows[0].day, "2026-03-05T00:00:00Z");
          const noRows = await admin.query({
            ...query,
            filters: [{ field: "tenant", op: "eq", value: "nobody" }],
          });
          assert.equal(noRows.rows.length, 5);
          assert.ok(
            noRows.rows.every(
              (r) =>
                r.day__missing === true &&
                r.revenue === null &&
                Number(r.orders) === 0,
            ),
          );
          const noGroups = await admin.query({
            ...query,
            dimensions: ["segment"],
            filters: [{ field: "tenant", op: "eq", value: "nobody" }],
          });
          assert.deepEqual(noGroups.rows, []);
          const filteredWindow = await admin.query({
            ...query,
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            timeRanges: [
              {
                ...range,
                range: {
                  kind: "absolute",
                  start: "2026-03-03",
                  end: "2026-03-04",
                },
              },
            ],
          });
          assert.deepEqual(
            filteredWindow.rows.map((r) => r.day__missing),
            [true, true, false, true, true],
          );
          assert.equal(Number(filteredWindow.rows[2].revenue), 0);
          const emptyWindow = await admin.query({
            ...query,
            timeRange: {
              ...range,
              range: {
                kind: "instant",
                start: "2026-03-01T00:00:00Z",
                end: "2026-03-01T00:00:00Z",
              },
            },
          });
          assert.deepEqual(emptyWindow.rows, []);
          const compare = await admin.query({
            ...query,
            timeRange: undefined,
            comparison: {
              range,
              baseline: {
                kind: "absolute",
                start: "2026-02-01",
                end: "2026-02-06",
              },
              timeAlignment: "position",
            },
            dimensions: ["segment"],
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            orderBy: [
              { field: "segment", direction: "asc", nulls: "first" },
              { field: "day", direction: "asc" },
            ],
          });
          assert.equal(compare.rows.length, 15);
          assert.deepEqual(
            [...new Set(compare.rows.map((r) => r.segment))],
            [null, "PREVIOUS_ONLY", "US"],
          );
          assert.ok(
            compare.rows
              .filter((r) => r.segment === "PREVIOUS_ONLY")
              .every((r) => r.day__missing === true),
          );
          const first = compare.rows.find(
            (r) => r.segment === "US" && r.day === "2026-03-01T00:00:00Z",
          )!;
          assert.equal(Number(first.revenue__change), 8);
          assert.equal(first.day__previous_missing, false);
          const csv = await viewer.exportChart(dashboard.id, "groups");
          assert.ok(csv.content.includes('"day__missing"'));
          assert.ok(csv.content.includes('"true"'));
          assert.ok(
            !csv.content.includes("SECRET") &&
              !csv.content.includes("99999") &&
              !csv.content.includes("OUTSIDE"),
          );
          const view = await admin.createSemanticView({
            name: "Calendar metrics",
            datasetId: dataset.id,
            grain: { kind: "rows", keys: ["occurred_at", "segment", "tenant"] },
            dimensions: [
              { field: "occurred_at", type: "timestamp", label: "When" },
              { field: "segment", type: "string", label: "Segment" },
            ],
            time: { field: "occurred_at", timezone: "UTC", grains: ["day"] },
            where: { field: "tenant", op: "eq", value: "alpha" },
            metrics: [
              {
                id: "revenue",
                kind: "aggregate",
                op: "sum",
                field: "amount",
                label: "Revenue",
              },
              { id: "orders", kind: "aggregate", op: "count", label: "Orders" },
              {
                id: "aov",
                kind: "ratio",
                numerator: "revenue",
                denominator: "orders",
                label: "Average",
                format: { style: "currency", currency: "USD", precision: 2 },
              },
            ],
          });
          const named = await admin.query({
            ...query,
            metrics: undefined,
            ratios: undefined,
            semantic: { viewId: view.id, metrics: ["aov"] },
          });
          assert.deepEqual(named.columns, ["day", "aov", "day__missing"]);
          assert.equal(named.rows[4].day__missing, true);
          assert.equal(named.rows[3].day__missing, false);
          assert.equal(named.rows[3].aov, null);
          assert.equal(named.formats!.aov.style, "currency");
          const namedWindows = await admin.query({
            ...query,
            metrics: undefined,
            ratios: undefined,
            semantic: { viewId: view.id, metrics: ["aov"] },
            windowMetrics: [
              {
                op: "moving_average",
                field: "aov",
                as: "average_aov",
                periods: 2,
              },
            ],
          });
          assert.deepEqual(namedWindows.columns, [
            "day",
            "aov",
            "average_aov",
            "day__missing",
          ]);
          assert.equal(namedWindows.formats!.average_aov.style, "currency");
          assert.equal(Number(namedWindows.rows[2].average_aov), 3.5);
          await assert.rejects(() =>
            admin.query({
              ...query,
              metrics: undefined,
              ratios: undefined,
              semantic: { viewId: view.id, metrics: ["aov"] },
              windowMetrics: [
                { op: "running_sum", field: "aov", as: "unsafe" },
              ],
            }),
          );
          const windowDashboard = await admin.createDashboard({
            title: "Cumulative",
            charts: [
              {
                id: "cumulative",
                title: "Revenue",
                type: "line",
                x: "day",
                y: "cumulative",
                query: windowQuery,
              },
            ],
          });
          const windowSession = await admin.createEmbed(windowDashboard.id, {
            allowedOrigins: ["https://host.example"],
            rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
          const windowViewer = createClient({
            baseUrl,
            token: windowSession.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          const windowCsv = await windowViewer.exportChart(
            windowDashboard.id,
            "cumulative",
          );
          assert.ok(windowCsv.content.includes('"cumulative"'));
          assert.ok(!windowCsv.content.includes("99999"));
          const latestWindow = await readMetadataSnapshot(dataDir);
          assert.throws(
            () => parseMetadata({ ...latestWindow, schemaVersion: 15 }),
            /Invalid or unsupported metadata/,
          );
          const paged = await admin.query({
            ...query,
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            limit: 2,
            offset: 2,
          });
          assert.equal(paged.rows.length, 2);
          assert.equal(paged.rows[0].day, "2026-03-03T00:00:00Z");
          assert.equal(paged.truncated, true);
          const snapshot = await readMetadataSnapshot(dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.equal(snapshot.schemaVersion, 24);
          assert.throws(() =>
            parseMetadata({ ...snapshot, schemaVersion: 14 }),
          );
          if (!extracted && process.env.SQL_PYTHON) {
            const sql = await admin.createDataset({
              name: "SQL calendar",
              connectionId: connection.id,
              columns: ["occurred_at", "amount", "segment"],
              sql: {
                text: `SELECT occurred_at,amount,segment FROM ${schema}.calendar_sales WHERE tenant=:tenant`,
                parameters: [
                  { name: "tenant", type: "string", source: "identity" },
                ],
              },
              validation: { identity: { tenant: "alpha" } },
            });
            const sqlResult = await admin.query({
              ...query,
              datasetId: sql.id,
              identity: { tenant: "alpha" },
            });
            assert.deepEqual(sqlResult.rows, result.rows);
            const sqlWindows = await admin.query({
              ...windowQuery,
              filters: undefined,
              datasetId: sql.id,
              identity: { tenant: "alpha" },
            });
            assert.deepEqual(sqlWindows.rows, windows.rows);
          }
        } finally {
          server.closeAllConnections();
          await new Promise<void>((done) => server.close(() => done()));
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
