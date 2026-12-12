import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer, UpstreamExecutor } from "../apps/server/src/index.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { createClient, ApiError } from "@flash_board/client";
import {
  querySchema,
  resolveTimeRange,
  freezeTimeRange,
  type TimeRange,
  type Query,
} from "@flash_board/schema";

test("calendar ranges resolve independent boundaries across DST, leap days and complete periods", () => {
  const base = {
    field: "occurred_at",
    type: "timestamp" as const,
    timezone: "America/New_York",
    weekStart: 7,
  };
  const cases = [
    [
      "2026-03-08",
      "2026-03-09",
      "2026-03-08T05:00:00Z",
      "2026-03-09T04:00:00Z",
    ],
    [
      "2026-11-01",
      "2026-11-02",
      "2026-11-01T04:00:00Z",
      "2026-11-02T05:00:00Z",
    ],
    [
      "2024-02-29",
      "2024-03-01",
      "2024-02-29T05:00:00Z",
      "2024-03-01T05:00:00Z",
    ],
  ];
  for (const [start, end, from, to] of cases) {
    const result = resolveTimeRange({
      ...base,
      range: { kind: "absolute", start, end },
    });
    assert.equal(result.start, from);
    assert.equal(result.end, to);
  }
  for (const [unit, start, end] of [
    ["day", "2026-03-17", "2026-03-18"],
    ["week", "2026-03-08", "2026-03-15"],
    ["month", "2026-02-01", "2026-03-01"],
    ["quarter", "2025-10-01", "2026-01-01"],
    ["year", "2025-01-01", "2026-01-01"],
  ] as const) {
    const result = resolveTimeRange(
      { ...base, range: { kind: "relative", unit, count: 1 } },
      Date.parse("2026-03-18T12:00:00Z"),
    );
    assert.equal(result.startDate, start);
    assert.equal(result.endDate, end);
  }
  const kathmandu = resolveTimeRange(
    {
      ...base,
      timezone: "Asia/Kathmandu",
      range: { kind: "relative", unit: "day", count: 1 },
    },
    Date.parse("2026-01-01T20:00:00Z"),
  );
  assert.equal(kathmandu.start, "2025-12-31T18:15:00Z");
  assert.equal(kathmandu.end, "2026-01-01T18:15:00Z");
  const date = resolveTimeRange({
    ...base,
    type: "date",
    range: { kind: "absolute", start: "2024-02-29", end: "2024-03-01" },
  });
  assert.equal(date.start, "2024-02-29");
  assert.equal(date.end, "2024-03-01");
  assert.throws(() =>
    resolveTimeRange({
      ...base,
      timezone: "Pacific/Apia",
      range: { kind: "absolute", start: "2011-12-30", end: "2011-12-31" },
    }),
  );
  for (const range of [
    { kind: "absolute", start: "2026-02-29", end: "2026-03-01" },
    { kind: "absolute", start: "2026-03-01", end: "2026-03-01" },
    { kind: "absolute", start: "0000-01-01", end: "2026-03-01" },
    { kind: "relative", unit: "day", count: 0 },
    { kind: "relative", unit: "month", count: 1, now: "2026-01-01" },
  ])
    assert.equal(
      querySchema.safeParse({ datasetId: "d", timeRange: { ...base, range } })
        .success,
      false,
    );
});

test("current periods and elapsed hours resolve exact cutoffs, including empty midnight and DST", () => {
  const base = {
    field: "occurred_at",
    type: "timestamp" as const,
    timezone: "America/New_York",
    weekStart: 7,
  };
  for (const [unit, start] of [
    ["day", "2026-03-18T04:00:00Z"],
    ["week", "2026-03-15T04:00:00Z"],
    ["month", "2026-03-01T05:00:00Z"],
    ["quarter", "2026-01-01T05:00:00Z"],
    ["year", "2026-01-01T05:00:00Z"],
  ] as const) {
    const input: TimeRange = { ...base, range: { kind: "current", unit } };
    const result = resolveTimeRange(
      input,
      Date.parse("2026-03-18T12:15:30.123Z"),
    );
    assert.equal(result.start, start);
    assert.equal(result.end, "2026-03-18T12:15:30.123Z");
    const frozen = freezeTimeRange(input, result);
    assert.ok(
      querySchema.safeParse({ datasetId: "d", timeRange: frozen }).success,
    );
    assert.equal(
      resolveTimeRange(frozen, Date.parse("2027-01-01T00:00:00Z")).end,
      result.end,
    );
  }
  for (const end of ["2026-03-09T04:00:00Z", "2026-11-02T05:00:00Z"]) {
    const result = resolveTimeRange(
      { ...base, range: { kind: "rolling", unit: "hour", count: 24 } },
      Date.parse(end),
    );
    assert.equal(Date.parse(result.end) - Date.parse(result.start), 86400000);
    assert.equal(
      result.start,
      end.startsWith("2026-03")
        ? "2026-03-08T04:00:00Z"
        : "2026-11-01T05:00:00Z",
    );
  }
  const midnight = resolveTimeRange(
    { ...base, range: { kind: "current", unit: "day" } },
    Date.parse("2026-03-08T05:00:00Z"),
  );
  assert.equal(midnight.start, midnight.end);
  const dates = resolveTimeRange(
    { ...base, type: "date", range: { kind: "current", unit: "month" } },
    Date.parse("2024-02-29T12:00:00Z"),
  );
  assert.equal(dates.start, "2024-02-01");
  assert.equal(dates.end, "2024-03-01");
  const fractional = resolveTimeRange(
    {
      ...base,
      timezone: "Asia/Kathmandu",
      range: { kind: "current", unit: "day" },
    },
    Date.parse("2026-01-01T20:00:00Z"),
  );
  assert.equal(fractional.start, "2026-01-01T18:15:00Z");
  for (const range of [
    { kind: "rolling", unit: "hour", count: 0 },
    { kind: "rolling", unit: "day", count: 1 },
    { kind: "current", unit: "month", now: "2026-03-01" },
    {
      kind: "instant",
      start: "2026-03-01T00:00:00.0001Z",
      end: "2026-03-02T00:00:00Z",
    },
    {
      kind: "instant",
      start: "2026-03-02T00:00:00Z",
      end: "2026-03-01T00:00:00Z",
    },
  ])
    assert.equal(
      querySchema.safeParse({ datasetId: "d", timeRange: { ...base, range } })
        .success,
      false,
    );
  for (const range of [
    { kind: "rolling", unit: "hour", count: 1 },
    {
      kind: "instant",
      start: "2026-03-01T00:00:00Z",
      end: "2026-03-02T00:00:00Z",
    },
  ])
    assert.equal(
      querySchema.safeParse({
        datasetId: "d",
        timeRange: { ...base, type: "date", range },
      }).success,
      false,
    );
});

for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  for (const bridge of engine === "sqlite" ? [false] : [false, true])
    test(
      `${engine}/${bridge ? "extracted" : "native"}: calendar ranges preserve boundaries, semantic policy and embeds`,
      {
        skip:
          (engine === "postgres" && !process.env.TEST_DATABASE_URL) ||
          (bridge && !process.env.CONNECTOR_PYTHON),
      },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-ranges-"));
        const file = join(dir, `events.${engine}`);
        const fixture = (await readFile("tests/fixture.sql", "utf8")).split(
          "-- Reporting timezone fixtures",
        )[1]!;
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
        const config = {
          dataDir: join(dir, "state"),
          port: 0,
          sqlPython: process.env.SQL_PYTHON,
          adminToken: "date-range-private-test-administrator-token",
          tokenSecret: "date-range-private-test-signing-secret",
          connectionKey: Buffer.alloc(32, 3).toString("base64"),
        };
        let queryTime: number | undefined;
        let queryClockReads = 0;
        const server = await createServer(config, {
          queryClock: () => {
            queryClockReads++;
            return queryTime ?? Date.now();
          },
          ...(bridge
            ? {
                executor: new UpstreamExecutor(process.env.CONNECTOR_PYTHON!, [
                  schema,
                ]),
              }
            : {}),
        });
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        const admin = createClient({ baseUrl, token: config.adminToken });
        try {
          const connection = await admin.createConnection({
            name: "Calendar source",
            connectionString:
              engine === "postgres"
                ? process.env.TEST_DATABASE_URL!
                : `${engine}://${bridge ? "/" : ""}${file}`,
          });
          const dataset = await admin.createDataset({
            name: "Events",
            connectionId: connection.id,
            schema,
            table: "reporting_times",
            columns: ["occurred_at", "amount", "scenario", "tenant"],
          });
          const timeRange: TimeRange = {
            field: "occurred_at",
            type: "timestamp",
            timezone: "America/New_York",
            weekStart: 7,
            range: { kind: "absolute", start: "2026-03-08", end: "2026-03-15" },
          };
          const input: Query = {
            datasetId: dataset.id,
            timeRange,
            metrics: [{ op: "sum", field: "amount", as: "total" }],
            filters: [
              { field: "scenario", op: "eq", value: "spring_week" },
              { field: "tenant", op: "eq", value: "alpha" },
            ],
          };
          assert.equal((await admin.validateQuery(input)).valid, true);
          const result = await admin.query(input);
          assert.equal(Number(result.rows[0].total), 6);
          assert.equal(result.timeRange!.start, "2026-03-08T05:00:00Z");
          assert.equal(result.timeRange!.end, "2026-03-15T04:00:00Z");
          assert.equal(
            Number(
              (
                await admin.query({
                  ...input,
                  timeRange: {
                    ...timeRange,
                    range: {
                      kind: "absolute",
                      start: "2026-11-01",
                      end: "2026-11-08",
                    },
                  },
                  filters: [
                    { field: "scenario", op: "eq", value: "fall_week" },
                    { field: "tenant", op: "eq", value: "alpha" },
                  ],
                })
              ).rows[0].total,
            ),
            6,
          );
          await assert.rejects(
            admin.query({
              ...input,
              timeRange: { ...timeRange, field: "unregistered" },
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "INVALID_COLUMN",
          );
          const view = await admin.createSemanticView({
            name: "Business dates",
            datasetId: dataset.id,
            grain: { kind: "rows", keys: ["occurred_at", "tenant"] },
            dimensions: [
              {
                field: "occurred_at",
                label: "Date",
                type: "timestamp",
                filterable: true,
              },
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
              grains: ["day", "week"],
            },
          });
          const semantic: Query = {
            datasetId: dataset.id,
            semantic: { viewId: view.id, metrics: ["total"] },
            timeRange: {
              field: "occurred_at",
              type: "timestamp",
              range: timeRange.range,
            },
            filters: [{ field: "scenario", op: "eq", value: "spring_week" }],
          };
          await assert.rejects(
            admin.query({
              ...semantic,
              timeRange: { ...semantic.timeRange!, timezone: "UTC" },
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "SEMANTIC_TIME_INVALID",
          );
          const dashboard = await admin.createDashboard({
            title: "Calendar",
            charts: [
              {
                id: "total",
                title: "Weekly total",
                type: "metric",
                query: semantic,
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
          assert.equal(
            Number(
              (await viewer.queryChart(dashboard.id, "total")).rows[0].total,
            ),
            6,
          );
          const csv = await viewer.exportChart(dashboard.id, "total");
          assert.match(csv.content, /"6"/);
          assert.ok(!csv.content.includes("99999"));
          const override = await fetch(
            `${baseUrl}/api/dashboards/${dashboard.id}/charts/total/query`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${session.token}`,
                Origin: "https://host.example",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                timeRange: {
                  ...timeRange,
                  range: {
                    kind: "absolute",
                    start: "2020-01-01",
                    end: "2030-01-01",
                  },
                },
              }),
            },
          );
          assert.equal(override.status, 400);
          assert.equal((await override.json()).error.code, "VALIDATION_ERROR");
          const controlled = await admin.createDashboard({
            title: "Controlled dates",
            dateFilters: [
              {
                id: "period",
                label: "Reporting period",
                targets: [
                  { chartId: "total", field: "occurred_at", type: "timestamp" },
                ],
                defaultRange: {
                  kind: "absolute",
                  start: "2026-03-08",
                  end: "2026-03-09",
                },
              },
            ],
            charts: [
              {
                id: "total",
                title: "Scoped dates",
                type: "metric",
                query: semantic,
              },
            ],
          });
          const scoped = await admin.createEmbed(controlled.id, {
            allowedOrigins: ["https://host.example"],
            rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
          const consumer = createClient({
            baseUrl,
            token: scoped.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          assert.equal(
            Number(
              (await consumer.queryChart(controlled.id, "total")).rows[0].total,
            ),
            2,
          );
          const selected = {
            period: {
              kind: "absolute" as const,
              start: "2026-03-09",
              end: "2026-03-15",
            },
          };
          const selectedResult = await consumer.queryChart(
            controlled.id,
            "total",
            [],
            { dateFilters: selected },
          );
          assert.equal(Number(selectedResult.rows[0].total), 4);
          assert.equal(selectedResult.timeRange!.startDate, "2026-03-08");
          assert.equal(selectedResult.timeRanges![0].startDate, "2026-03-09");
          assert.match(
            (
              await consumer.exportChart(controlled.id, "total", [], {
                dateFilters: selected,
              })
            ).content,
            /"4"/,
          );
          assert.equal(
            Number(
              (
                await consumer.queryChart(controlled.id, "total", [], {
                  dateFilters: { period: null },
                })
              ).rows[0].total,
            ),
            6,
          );
          assert.equal(
            Number(
              (
                await consumer.queryChart(controlled.id, "total", [], {
                  dateFilters: {
                    period: {
                      kind: "absolute",
                      start: "2020-01-01",
                      end: "2030-01-01",
                    },
                  },
                })
              ).rows[0].total,
            ),
            6,
          );
          assert.equal(
            (
              await consumer.queryChart(controlled.id, "total", [], {
                dateFilters: {
                  period: {
                    kind: "absolute",
                    start: "2024-01-01",
                    end: "2024-02-01",
                  },
                },
              })
            ).rows[0].total,
            null,
          );
          await assert.rejects(
            consumer.queryChart(controlled.id, "total", [], {
              dateFilters: { unknown: null },
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "INVALID_DATE_FILTER",
          );
          await assert.rejects(
            admin.createDashboard({
              title: "Bad binding",
              dateFilters: [
                {
                  id: "period",
                  label: "Period",
                  targets: [
                    { chartId: "total", field: "tenant", type: "timestamp" },
                  ],
                },
              ],
              charts: [
                {
                  id: "total",
                  title: "Scoped dates",
                  type: "metric",
                  query: semantic,
                },
              ],
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "SEMANTIC_TIME_INVALID",
          );
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          delete snapshot.embedSessions;
          assert.equal(snapshot.schemaVersion, 26);
          assert.equal(
            parseMetadata({ ...snapshot, schemaVersion: 11 }).schemaVersion,
            26,
          );
          assert.throws(() => parseMetadata({ ...snapshot, schemaVersion: 9 }));
          assert.throws(() =>
            parseMetadata({ ...snapshot, schemaVersion: 10 }),
          );
          const dates = await admin.createDataset({
            name: "Dates",
            connectionId: connection.id,
            schema,
            table: "reporting_dates",
            columns: ["day", "amount", "tenant"],
          });
          const dateQuery: Query = {
            datasetId: dates.id,
            timeRange: {
              field: "day",
              type: "date",
              timezone: "Asia/Kathmandu",
              range: {
                kind: "absolute",
                start: "2024-02-29",
                end: "2024-03-01",
              },
            },
            metrics: [{ op: "sum", field: "amount", as: "total" }],
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
          };
          const mapped = await admin.createDashboard({
            title: "One range, two fields",
            dateFilters: [
              {
                id: "period",
                label: "Period",
                defaultRange: {
                  kind: "absolute",
                  start: "2024-02-29",
                  end: "2024-03-01",
                },
                targets: [
                  {
                    chartId: "events",
                    field: "occurred_at",
                    type: "timestamp",
                    timezone: "America/New_York",
                  },
                  { chartId: "dates", field: "day", type: "date" },
                ],
              },
            ],
            charts: [
              {
                id: "events",
                title: "Events",
                type: "metric",
                query: {
                  datasetId: dataset.id,
                  metrics: [{ op: "sum", field: "amount", as: "total" }],
                  filters: [{ field: "scenario", op: "eq", value: "leap" }],
                },
              },
              {
                id: "dates",
                title: "Dates",
                type: "metric",
                query: {
                  datasetId: dates.id,
                  metrics: [{ op: "sum", field: "amount", as: "total" }],
                },
              },
            ],
          });
          const mappedSession = await admin.createEmbed(mapped.id, {
            allowedOrigins: ["https://host.example"],
            rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
          });
          const mappedViewer = createClient({
            baseUrl,
            token: mappedSession.token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://host.example",
                },
              }),
          });
          assert.equal(
            Number(
              (await mappedViewer.queryChart(mapped.id, "events")).rows[0]
                .total,
            ),
            60,
          );
          assert.equal(
            Number(
              (await mappedViewer.queryChart(mapped.id, "dates")).rows[0].total,
            ),
            2,
          );
          await assert.rejects(
            admin.updateDataset(
              dates.id,
              {
                name: "Dates",
                connectionId: connection.id,
                schema,
                table: "reporting_dates",
                columns: ["amount", "tenant"],
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("dataset", dates.id)
                ).version,
              },
            ),
            (e: unknown) =>
              e instanceof ApiError && e.code === "DATASET_IN_USE",
          );
          assert.equal(Number((await admin.query(dateQuery)).rows[0].total), 2);
          queryTime = Date.parse("2026-03-08T07:00:00.123Z");
          for (const range of [
            { kind: "current", unit: "day" },
            { kind: "rolling", unit: "hour", count: 1 },
          ] as const) {
            const readsBefore = queryClockReads;
            const partial = await admin.query({
              ...input,
              timeRange: { ...timeRange, range },
              timeRanges: [
                { ...timeRange, range: { kind: "current", unit: "year" } },
              ],
              filters: [
                { field: "scenario", op: "eq", value: "spring" },
                { field: "tenant", op: "eq", value: "alpha" },
              ],
            });
            assert.equal(Number(partial.rows[0].total), 40);
            assert.equal(
              queryClockReads,
              readsBefore + 1,
              "all ranges use one service clock reading",
            );
            assert.equal(partial.timeRanges![0].end, partial.timeRange!.end);
            assert.equal(partial.timeRange!.end, "2026-03-08T07:00:00.123Z");
          }
          queryTime = Date.parse("2026-03-08T05:00:00Z");
          const emptyCurrent = await admin.query({
            ...input,
            timeRange: {
              ...timeRange,
              range: { kind: "current", unit: "day" },
            },
          });
          assert.equal(
            emptyCurrent.rows[0].total,
            null,
            "midnight current interval is valid and empty",
          );
          queryTime = Date.parse("2024-02-29T12:00:00Z");
          const dateCurrent = await admin.query({
            ...dateQuery,
            timeRange: {
              ...dateQuery.timeRange!,
              range: { kind: "current", unit: "month" },
            },
          });
          assert.equal(
            Number(dateCurrent.rows[0].total),
            3,
            "date-only current month includes today",
          );
          queryTime = Date.parse("2026-03-08T07:00:00.123Z");
          const currentSelected = await consumer.queryChart(
            controlled.id,
            "total",
            [],
            { dateFilters: { period: { kind: "current", unit: "week" } } },
          );
          assert.equal(Number(currentSelected.rows[0].total), 2);
          assert.equal(
            currentSelected.timeRanges![0].end,
            "2026-03-08T07:00:00.123Z",
          );
          assert.match(
            (
              await consumer.exportChart(controlled.id, "total", [], {
                dateFilters: {
                  period: { kind: "rolling", unit: "hour", count: 24 },
                },
              })
            ).content,
            /"2"/,
          );
          const savedCurrent = await admin.createDashboard({
            title: "Current cutoff",
            charts: [
              {
                id: "current",
                title: "Current",
                type: "metric",
                query: {
                  ...input,
                  timeRange: {
                    ...timeRange,
                    range: { kind: "current", unit: "month" },
                  },
                },
              },
            ],
          });
          const latest = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete latest.assetHistory;
          assert.throws(() => parseMetadata({ ...latest, schemaVersion: 11 }));
          assert.equal(parseMetadata(latest).schemaVersion, 26);
          await admin.deleteDashboard(savedCurrent.id);
          queryTime = undefined;
          const currentYear = new Date().getUTCFullYear();
          assert.ok(
            currentYear > 2024 && currentYear < 2034,
            "Fixture needs a relative range containing leap year 2024",
          );
          const relative = await admin.query({
            ...dateQuery,
            timeRange: {
              ...dateQuery.timeRange!,
              timezone: "UTC",
              range: { kind: "relative", unit: "year", count: 10 },
            },
          });
          assert.equal(Number(relative.rows[0].total), 7);
          assert.equal(relative.timeRange!.endDate, `${currentYear}-01-01`);
          if (!bridge && process.env.SQL_PYTHON) {
            const saved = await admin.createDataset({
              name: "SQL dates",
              connectionId: connection.id,
              columns: ["occurred_at", "amount", "scenario"],
              sql: {
                text: `SELECT occurred_at, amount, scenario FROM ${schema}.reporting_times WHERE tenant = :tenant`,
                parameters: [
                  { name: "tenant", source: "identity", type: "string" },
                ],
              },
              validation: { identity: { tenant: "alpha" } },
            });
            const sqlQuery = {
              ...input,
              datasetId: saved.id,
              filters: [
                { field: "scenario", op: "eq" as const, value: "spring_week" },
              ],
            };
            queryTime = Date.parse("2026-03-08T07:00:00.123Z");
            const currentSql = {
              ...sqlQuery,
              timeRange: {
                ...timeRange,
                range: { kind: "current" as const, unit: "week" as const },
              },
            };
            const currentSqlResult = await admin.query({
              ...currentSql,
              identity: { tenant: "alpha" },
            });
            assert.equal(Number(currentSqlResult.rows[0].total), 2);
            assert.equal(
              currentSqlResult.timeRange!.end,
              "2026-03-08T07:00:00.123Z",
            );
            await assert.rejects(
              admin.query(currentSql),
              (e: unknown) =>
                e instanceof ApiError && e.code === "SQL_PARAMETER_REQUIRED",
            );
            queryTime = undefined;
            assert.equal(
              Number(
                (
                  await admin.query({
                    ...sqlQuery,
                    identity: { tenant: "alpha" },
                  })
                ).rows[0].total,
              ),
              6,
            );
            await assert.rejects(
              admin.query(sqlQuery),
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
