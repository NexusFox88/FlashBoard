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
          const snapshot = await readMetadataSnapshot(config.dataDir);
          assert.equal(snapshot.schemaVersion, 10);
          assert.throws(() => parseMetadata({ ...snapshot, schemaVersion: 9 }));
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
          assert.equal(Number((await admin.query(dateQuery)).rows[0].total), 2);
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
