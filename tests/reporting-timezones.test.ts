import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer, UpstreamExecutor } from "../apps/server/src/index.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import {
  createClient,
  ApiError,
  type Query,
  type SemanticViewInput,
} from "@flash_board/client";
import { querySchema } from "@flash_board/schema";

for (const engine of ["duckdb", "postgres"] as const)
  for (const bridge of [false, true]) {
    test(
      `${engine}/${bridge ? "extracted" : "native"}: reporting zones preserve DST hours, calendar boundaries and embed scope`,
      {
        skip:
          (engine === "postgres" && !process.env.TEST_DATABASE_URL) ||
          (bridge && !process.env.CONNECTOR_PYTHON),
      },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-zones-"));
        const file = join(dir, "events.duckdb");
        if (engine === "duckdb") {
          const db = await DuckDBInstance.create(file);
          const conn = await db.connect();
          await conn.run(
            (await readFile("tests/fixture.sql", "utf8")).split(
              "-- Reporting timezone fixtures",
            )[1]!,
          );
          conn.closeSync();
          db.closeSync();
        }
        const schema = engine === "duckdb" ? "main" : "public";
        const config = {
          dataDir: join(dir, "state"),
          metadataBackend: "sqlite" as const,
          port: 0,
          sqlPython: process.env.SQL_PYTHON,
          adminToken: "timezone-test-private-administrator-token",
          tokenSecret: "timezone-test-private-signing-secret",
          connectionKey: Buffer.alloc(32, 9).toString("base64"),
        };
        const server = await createServer(
          config,
          bridge
            ? {
                executor: new UpstreamExecutor(process.env.CONNECTOR_PYTHON!, [
                  schema,
                ]),
              }
            : undefined,
        );
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        const admin = createClient({ baseUrl, token: config.adminToken });
        try {
          const credential =
            engine === "postgres"
              ? process.env.TEST_DATABASE_URL!
              : bridge
                ? `duckdb:///${file}`
                : `duckdb://${file}`;
          const connection = await admin.createConnection({
            name: "Timezone fixture",
            connectionString: credential,
          });
          const dataset = await admin.createDataset({
            name: "Reporting events",
            connectionId: connection.id,
            schema,
            table: "reporting_times",
            columns: ["occurred_at", "amount", "scenario", "tenant"],
          });
          const definition: SemanticViewInput = {
            name: "New York reporting",
            datasetId: dataset.id,
            grain: { kind: "rows", keys: ["occurred_at", "tenant"] },
            dimensions: [
              { field: "occurred_at", label: "When", type: "timestamp" },
              { field: "scenario", label: "Scenario", type: "string" },
            ],
            metrics: [
              {
                id: "total",
                label: "Amount",
                kind: "aggregate",
                op: "sum",
                field: "amount",
              },
            ],
            time: {
              field: "occurred_at",
              timezone: "America/New_York",
              weekStart: 7,
              grains: ["hour", "day", "week", "month", "quarter", "year"],
            },
          };
          const view = await admin.createSemanticView(definition);
          const query: Query = {
            datasetId: dataset.id,
            semantic: { viewId: view.id, metrics: ["total"] },
            timeDimensions: [
              { field: "occurred_at", grain: "hour", as: "period" },
            ],
            filters: [{ field: "scenario", op: "eq", value: "fall" }],
            orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
          };
          const dashboard = await admin.createDashboard({
            title: "Reporting calendar",
            charts: [
              {
                id: "hours",
                title: "Repeated local hours",
                type: "line",
                x: "period",
                y: "total",
                query,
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
          const fall = await viewer.queryChart(dashboard.id, "hours");
          assert.deepEqual(fall.timezones, { period: "America/New_York" });
          assert.deepEqual(
            fall.rows.map((r) => [
              new Date(String(r.period)).toISOString(),
              Number(r.total),
            ]),
            [
              ["2026-11-01T05:00:00.000Z", 10],
              ["2026-11-01T06:00:00.000Z", 20],
              ["2026-11-01T07:00:00.000Z", 30],
            ],
          );
          const csv = await viewer.exportChart(dashboard.id, "hours");
          assert.match(csv.content, /2026-11-01/);
          assert.ok(!csv.content.includes("99999"));
          const run = async (
            scenario: string,
            grain: NonNullable<Query["timeDimensions"]>[number]["grain"],
            timezone = "America/New_York",
          ) => {
            const result = await admin.query({
              datasetId: dataset.id,
              timeDimensions: [
                { field: "occurred_at", grain, as: "period", timezone },
              ],
              metrics: [{ op: "sum", field: "amount", as: "total" }],
              filters: [
                { field: "scenario", op: "eq", value: scenario },
                { field: "tenant", op: "eq", value: "alpha" },
              ],
              orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
            });
            return result.rows.map((r) => [
              r.period === null
                ? null
                : new Date(String(r.period)).toISOString(),
              Number(r.total),
            ]);
          };
          assert.deepEqual(await run("spring", "hour"), [
            ["2026-03-08T06:00:00.000Z", 40],
            ["2026-03-08T07:00:00.000Z", 50],
          ]);
          assert.deepEqual(await run("spring", "day"), [
            ["2026-03-08T05:00:00.000Z", 90],
          ]);
          assert.deepEqual(await run("fall", "day"), [
            ["2026-11-01T04:00:00.000Z", 60],
          ]);
          assert.deepEqual(await run("leap", "day"), [
            ["2024-02-29T05:00:00.000Z", 60],
          ]);
          assert.deepEqual(await run("year", "year"), [
            ["2025-01-01T05:00:00.000Z", 70],
          ]);
          assert.deepEqual(await run("year", "week"), [
            ["2025-12-29T05:00:00.000Z", 70],
          ]);
          assert.deepEqual(await run("year", "month"), [
            ["2025-12-01T05:00:00.000Z", 70],
          ]);
          assert.deepEqual(await run("year", "quarter"), [
            ["2025-10-01T04:00:00.000Z", 70],
          ]);
          assert.deepEqual(await run("fraction", "hour", "Asia/Kathmandu"), [
            ["2026-01-01T00:15:00.000Z", 80],
          ]);
          assert.deepEqual(await run("null", "day"), [[null, 90]]);
          const weekQuery = (weekStart: number, scenario: string): Query => ({
            datasetId: dataset.id,
            timeDimensions: [
              {
                field: "occurred_at",
                grain: "week",
                as: "period",
                timezone: "America/New_York",
                weekStart,
              },
            ],
            metrics: [{ field: "amount", op: "sum", as: "total" }],
            filters: [
              { field: "scenario", op: "eq", value: scenario },
              { field: "tenant", op: "eq", value: "alpha" },
            ],
            orderBy: [{ field: "period", direction: "asc" }],
          });
          const rows = (result: Awaited<ReturnType<typeof admin.query>>) =>
            result.rows.map((r) => [
              new Date(String(r.period)).toISOString(),
              Number(r.total),
            ]);
          const yearStarts = [
            "2025-12-29",
            "2025-12-30",
            "2025-12-31",
            "2025-12-25",
            "2025-12-26",
            "2025-12-27",
            "2025-12-28",
          ];
          for (let weekStart = 1; weekStart <= 7; weekStart++)
            assert.deepEqual(
              rows(await admin.query(weekQuery(weekStart, "year"))),
              [[yearStarts[weekStart - 1] + "T05:00:00.000Z", 70]],
            );
          assert.deepEqual(
            rows(await admin.query(weekQuery(7, "spring_week"))),
            [
              ["2026-03-01T05:00:00.000Z", 1],
              ["2026-03-08T05:00:00.000Z", 6],
              ["2026-03-15T04:00:00.000Z", 8],
            ],
          );
          assert.deepEqual(rows(await admin.query(weekQuery(7, "fall_week"))), [
            ["2026-10-25T04:00:00.000Z", 1],
            ["2026-11-01T04:00:00.000Z", 6],
            ["2026-11-08T05:00:00.000Z", 8],
          ]);
          const weekly = await admin.createDashboard({
            title: "Sunday business week",
            charts: [
              {
                id: "weeks",
                title: "Weeks",
                type: "line",
                x: "period",
                y: "total",
                query: {
                  ...query,
                  timeDimensions: [
                    { field: "occurred_at", grain: "week", as: "period" },
                  ],
                  filters: [
                    { field: "scenario", op: "eq", value: "spring_week" },
                  ],
                },
              },
            ],
          });
          const weeklySession = await admin.createEmbed(weekly.id, {
            allowedOrigins: ["https://host.example"],
            rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
          const weeklyViewer = createClient({
            baseUrl,
            token: weeklySession.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          assert.deepEqual(
            rows(await weeklyViewer.queryChart(weekly.id, "weeks")),
            [
              ["2026-03-01T05:00:00.000Z", 1],
              ["2026-03-08T05:00:00.000Z", 6],
              ["2026-03-15T04:00:00.000Z", 8],
            ],
          );
          await assert.rejects(
            admin.query({
              ...query,
              timeDimensions: [
                {
                  field: "occurred_at",
                  grain: "week",
                  as: "period",
                  weekStart: 1,
                },
              ],
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "SEMANTIC_TIME_INVALID",
          );
          if (!bridge && process.env.SQL_PYTHON) {
            const source = await admin.createDataset({
              name: "SQL reporting source",
              connectionId: connection.id,
              columns: dataset.columns,
              sql: {
                text: `SELECT * FROM ${schema}.reporting_times WHERE tenant=:tenant`,
                parameters: [
                  { name: "tenant", source: "identity", type: "string" },
                ],
              },
              validation: { identity: { tenant: "alpha" } },
            });
            const result = await admin.query({
              datasetId: source.id,
              identity: { tenant: "alpha" },
              timeDimensions: [
                {
                  field: "occurred_at",
                  grain: "hour",
                  as: "period",
                  timezone: "America/New_York",
                },
              ],
              metrics: [{ op: "sum", field: "amount", as: "total" }],
              filters: [{ field: "scenario", op: "eq", value: "fall" }],
              orderBy: [{ field: "period", direction: "asc" }],
            });
            assert.deepEqual(
              result.rows.map((r) => [
                new Date(String(r.period)).toISOString(),
                Number(r.total),
              ]),
              [
                ["2026-11-01T05:00:00.000Z", 10],
                ["2026-11-01T06:00:00.000Z", 20],
                ["2026-11-01T07:00:00.000Z", 30],
              ],
            );
            assert.deepEqual(
              rows(
                await admin.query({
                  ...weekQuery(7, "spring_week"),
                  datasetId: source.id,
                  identity: { tenant: "alpha" },
                }),
              ),
              [
                ["2026-03-01T05:00:00.000Z", 1],
                ["2026-03-08T05:00:00.000Z", 6],
                ["2026-03-15T04:00:00.000Z", 8],
              ],
            );
          }
          await assert.rejects(
            admin.query({
              ...query,
              timeDimensions: [
                { ...query.timeDimensions![0]!, timezone: "UTC" },
              ],
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "SEMANTIC_TIME_INVALID",
          );
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.equal(snapshot.schemaVersion, 26);
          assert.throws(() => parseMetadata({ ...snapshot, schemaVersion: 7 }));
          assert.throws(() => parseMetadata({ ...snapshot, schemaVersion: 8 }));
          await admin.updateSemanticView(
            view.id,
            {
              ...definition,
              time: { ...definition.time!, weekStart: 1 },
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("semanticView", view.id)
              ).version,
            },
          );
          await assert.rejects(weeklyViewer.queryChart(weekly.id, "weeks"));
          await admin.updateSemanticView(
            view.id,
            {
              ...definition,
              time: { ...definition.time!, timezone: "Asia/Shanghai" },
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("semanticView", view.id)
              ).version,
            },
          );
          await assert.rejects(viewer.queryChart(dashboard.id, "hours"));
        } finally {
          server.close();
          await once(server, "close");
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
  }

test("timezone input rejects expressions, arbitrary offsets and missing zones; v7 empty metadata migrates", () => {
  for (const timezone of [
    "Mars/Base",
    "+08:00",
    "UTC');SELECT 1--",
    "",
    "x".repeat(101),
  ]) {
    assert.equal(
      querySchema.safeParse({
        datasetId: "d",
        timeDimensions: [{ field: "t", grain: "day", as: "day", timezone }],
      }).success,
      false,
    );
  }
  assert.equal(
    parseMetadata({
      schemaVersion: 7,
      connections: [],
      datasets: [],
      dashboards: [],
    }).schemaVersion,
    26,
  );
});
