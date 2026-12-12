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
  chartSchema,
  resolveChartDrill,
  type Chart,
} from "@flash_board/schema";
import { drillTimeRange } from "../packages/schema/src/drill-time.js";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";

test("calendar drill uses civil periods, elapsed repeated hours and partial-hour DST buckets", () => {
  const time = {
    field: "occurred_at",
    as: "period",
    grain: "day" as const,
    timezone: "America/New_York",
  };
  assert.deepEqual(
    drillTimeRange(time, "timestamp", "2026-03-08T05:00:00.000Z").range,
    {
      kind: "instant",
      start: "2026-03-08T05:00:00Z",
      end: "2026-03-09T04:00:00Z",
    },
  );
  for (const hour of ["05", "06"])
    assert.deepEqual(
      drillTimeRange(
        { ...time, grain: "hour" },
        "timestamp",
        `2026-11-01T${hour}:00:00Z`,
      ).range,
      {
        kind: "instant",
        start: `2026-11-01T${hour}:00:00Z`,
        end: `2026-11-01T0${Number(hour) + 1}:00:00Z`,
      },
    );
  assert.deepEqual(
    drillTimeRange(
      { ...time, grain: "hour", timezone: "Australia/Lord_Howe" },
      "timestamp",
      "2026-04-04T14:30:00Z",
    ).range,
    {
      kind: "instant",
      start: "2026-04-04T15:00:00Z",
      end: "2026-04-04T15:30:00Z",
    },
  );
  assert.deepEqual(
    drillTimeRange(
      { ...time, grain: "month", timezone: "UTC" },
      "date",
      "2024-02-01 00:00:00",
    ).range,
    {
      kind: "absolute",
      start: "2024-02-01",
      end: "2024-03-01",
    },
  );
  assert.throws(() =>
    drillTimeRange(time, "timestamp", "2026-03-08T12:00:00Z"),
  );
  assert.throws(() =>
    drillTimeRange(time, "timestamp", "private invalid selection"),
  );
  const chart: Chart = {
    id: "trend",
    title: "Revenue",
    type: "line",
    x: "period",
    y: "total",
    query: {
      datasetId: "orders",
      timeDimensions: [{ field: "occurred_at", grain: "year", as: "period" }],
      metrics: [{ op: "sum", field: "amount", as: "total" }],
    },
    drilldown: {
      time: { type: "timestamp", grains: ["quarter", "month", "day", "hour"] },
      dimensions: ["industry"],
    },
  };
  assert.ok(chartSchema.safeParse(chart).success);
  assert.equal(
    chartSchema.safeParse({
      ...chart,
      drilldown: {
        ...chart.drilldown,
        time: { type: "timestamp", grains: ["day", "month"] },
      },
    }).success,
    false,
  );
  assert.throws(
    () => resolveChartDrill(chart, { values: ["private invalid selection"] }),
    (e: unknown) => e instanceof Error && !e.message.includes("private"),
  );
});

for (const engine of ["sqlite", "duckdb"] as const)
  for (const sql of [false, true])
    test(
      `${engine}/${sql ? "sql" : "table"}: month → industry → scoped source rows preserve semantic calendar, fixed ranges and CSV`,
      { skip: sql && !process.env.SQL_PYTHON },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-time-drill-"));
        const source = join(dir, `orders.${engine}`);
        const zone = engine === "duckdb" ? "America/New_York" : "UTC";
        const fixture = `CREATE TABLE orders(id INTEGER,tenant TEXT,industry TEXT,amount INTEGER,status TEXT,occurred_at TIMESTAMP);
        INSERT INTO orders VALUES
        (1,'alpha','Retail',10,'paid','2026-03-08 06:30:00'),
        (2,'alpha','Retail',20,'paid','2026-03-08 07:30:00'),
        (3,'alpha','Tech',30,'paid','2026-03-09 12:00:00'),
        (4,'alpha','Retail',40,'paid','2026-04-01 12:00:00'),
        (5,'alpha','Retail',900,'refunded','2026-03-08 06:30:00'),
        (1,'beta','Retail',99999,'paid','2026-03-08 06:30:00'),
        (6,'alpha',NULL,5,'paid',NULL),
        (7,'alpha','Retail',70,'paid','2026-11-01 05:30:00'),
        (8,'alpha','Retail',80,'paid','2026-11-01 06:30:00');`;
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
          adminToken: "time-drill-administrator-private-token-32",
          tokenSecret: "time-drill-signature-private-secret-32",
          connectionKey: Buffer.alloc(32, 9).toString("base64"),
          sqlPython: process.env.SQL_PYTHON,
        };
        const server = await createServer(config);
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        try {
          const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
          const admin = createClient({ baseUrl, token: config.adminToken });
          const connection = await admin.createConnection({
            name: engine,
            connectionString: `${engine}://${source}`,
          });
          const dataset = await admin.createDataset({
            name: "Orders",
            connectionId: connection.id,
            columns: [
              "id",
              "tenant",
              "industry",
              "amount",
              "status",
              "occurred_at",
            ],
            ...(sql
              ? {
                  sql: {
                    text: "SELECT id,tenant,industry,amount,status,occurred_at FROM orders WHERE tenant=:tenant",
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
            datasetId: dataset.id,
            grain: { kind: "rows", keys: ["tenant", "id"] },
            dimensions: [
              {
                field: "industry",
                label: "Industry",
                type: "string",
                filterable: true,
              },
              {
                field: "occurred_at",
                label: "Order time",
                type: "timestamp",
                filterable: true,
              },
            ],
            metrics: [
              {
                id: "total",
                label: "Revenue",
                kind: "aggregate",
                op: "sum",
                field: "amount",
              },
            ],
            where: { field: "status", op: "eq", value: "paid" },
            time: {
              field: "occurred_at",
              timezone: zone,
              grains: ["month", "day", "hour"],
            },
          });
          const chart: Chart = {
            id: "trend",
            title: "Revenue",
            type: "line",
            x: "period",
            y: "total",
            query: {
              datasetId: dataset.id,
              timeDimensions: [
                { field: "occurred_at", grain: "month", as: "period" },
              ],
              semantic: { viewId: view.id, metrics: ["total"] },
              orderBy: [{ field: "period", direction: "asc" }],
            },
            drilldown: {
              time: { type: "timestamp", grains: [] },
              dimensions: ["industry"],
              details: {
                columns: ["id", "industry", "amount"],
                orderBy: [{ field: "id", direction: "asc" }],
                limit: 1,
              },
            },
          };
          const dashboard = await admin.createDashboard({
            title: "Time exploration",
            charts: [
              chart,
              {
                ...chart,
                id: "fixed",
                query: {
                  ...chart.query,
                  timeRange: {
                    field: "occurred_at",
                    type: "timestamp",
                    range: {
                      kind: "absolute",
                      start: "2026-03-08",
                      end: "2026-03-09",
                    },
                  },
                },
              },
              {
                ...chart,
                id: "daily",
                drilldown: {
                  ...chart.drilldown!,
                  time: { type: "timestamp", grains: ["day", "hour"] },
                },
              },
            ],
          });
          const session = await admin.createEmbed(dashboard.id, {
            allowedOrigins: ["https://host.example"],
            ...(sql
              ? { identity: { [dataset.id]: { tenant: "alpha" } } }
              : {
                  rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
                }),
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
          const root = await viewer.queryChart(dashboard.id, "trend");
          const march = root.rows.find((r) => Number(r.total) === 60)!
            .period as string;
          const grouped = await viewer.queryChart(dashboard.id, "trend", [], {
            drill: { values: [march] },
          });
          assert.deepEqual(
            grouped.rows.map((r) => [r.industry, Number(r.total)]),
            [
              ["Retail", 30],
              ["Tech", 30],
            ],
          );
          const fixed = await viewer.queryChart(dashboard.id, "fixed", [], {
            drill: { values: [march] },
          });
          assert.deepEqual(
            fixed.rows.map((r) => [r.industry, Number(r.total)]),
            [["Retail", 30]],
          );
          const options = {
            drill: { values: [march, "Retail"], details: true },
            page: 1,
          };
          const detail = await viewer.queryChart(
            dashboard.id,
            "trend",
            [],
            options,
          );
          assert.deepEqual(
            detail.rows.map((r) => [Number(r.id), Number(r.amount)]),
            [[2, 20]],
          );
          assert.equal(
            (await viewer.exportChart(dashboard.id, "trend", [], options))
              .content,
            '"id","industry","amount"\r\n"2","Retail","20"\r\n',
          );
          assert.deepEqual(
            (
              await viewer.queryChart(dashboard.id, "trend", [], {
                drill: { values: [null] },
              })
            ).rows.map((r) => [r.industry, Number(r.total)]),
            [[null, 5]],
          );
          const days = await viewer.queryChart(dashboard.id, "daily", [], {
            drill: { values: [march] },
          });
          assert.deepEqual(
            days.rows.map((r) => Number(r.total)),
            [30, 30],
          );
          const hours = await viewer.queryChart(dashboard.id, "daily", [], {
            drill: { values: [march, days.rows[0].period as string] },
          });
          assert.deepEqual(
            hours.rows.map((r) => Number(r.total)),
            [10, 20],
          );
          const hourDetail = await viewer.queryChart(
            dashboard.id,
            "daily",
            [],
            {
              drill: {
                values: [
                  march,
                  days.rows[0].period as string,
                  hours.rows[1].period as string,
                  "Retail",
                ],
                details: true,
              },
            },
          );
          assert.deepEqual(
            hourDetail.rows.map((r) => Number(r.id)),
            [2],
          );
          if (engine === "duckdb") {
            const november = root.rows.find((r) => Number(r.total) === 150)!
              .period as string;
            const fallDays = await viewer.queryChart(
              dashboard.id,
              "daily",
              [],
              { drill: { values: [november] } },
            );
            const fallHours = await viewer.queryChart(
              dashboard.id,
              "daily",
              [],
              {
                drill: {
                  values: [november, fallDays.rows[0].period as string],
                },
              },
            );
            assert.deepEqual(
              fallHours.rows.map((r) => Number(r.total)),
              [70, 80],
            );
            for (const [i, hour] of fallHours.rows.entries()) {
              const selected = await viewer.queryChart(
                dashboard.id,
                "daily",
                [],
                {
                  drill: {
                    values: [
                      november,
                      fallDays.rows[0].period as string,
                      hour.period as string,
                    ],
                    details: true,
                  },
                },
              );
              assert.deepEqual(
                selected.rows.map((r) => Number(r.id)),
                [7 + i],
              );
            }
          }
          await assert.rejects(
            viewer.queryChart(dashboard.id, "trend", [], {
              drill: { values: ["2026-03-15T12:00:00Z"] },
            }),
            (e: unknown) => e instanceof ApiError && e.code === "INVALID_DRILL",
          );
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.throws(
            () => parseMetadata({ ...snapshot, schemaVersion: 19 }),
            /Invalid or unsupported metadata/,
          );
        } finally {
          server.close();
          await once(server, "close");
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
