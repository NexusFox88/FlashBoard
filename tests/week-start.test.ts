import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import { querySchema } from "@flash_board/schema";
import { parseMetadata } from "../apps/server/src/metadata.js";

test("SQLite UTC calendar supports all seven week starts and preserves signed scope", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-week-start-"));
  const source = join(dir, "source.sqlite");
  const db = new Database(source);
  db.exec(
    (await readFile("tests/fixture.sql", "utf8"))
      .split("-- Reporting timezone fixtures")[1]!
      .replaceAll("TIMESTAMPTZ", "TEXT"),
  );
  db.close();
  const server = await createServer({
    dataDir: join(dir, "state"),
    port: 0,
    adminToken: "week-start-private-administrator-token",
    tokenSecret: "week-start-private-signature-token",
    connectionKey: Buffer.alloc(32, 4).toString("base64"),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const admin = createClient({
    baseUrl,
    token: "week-start-private-administrator-token",
  });
  try {
    const connection = await admin.createConnection({
      name: "SQLite",
      connectionString: `sqlite://${source}`,
    });
    assert.equal(
      (await admin.getConnectionConnector(connection.id)).capabilities
        ?.configurableWeekStart,
      true,
    );
    assert.equal(
      (await admin.getConnectionConnector(connection.id)).capabilities
        ?.reportingTimezones,
      false,
    );
    const dataset = await admin.createDataset({
      name: "Dates",
      connectionId: connection.id,
      schema: "main",
      table: "reporting_times",
      columns: ["occurred_at", "amount", "scenario", "tenant"],
    });
    const starts = [
      "2025-12-29",
      "2025-12-30",
      "2025-12-31",
      "2026-01-01",
      "2025-12-26",
      "2025-12-27",
      "2025-12-28",
    ];
    for (let weekStart = 1; weekStart <= 7; weekStart++) {
      const result = await admin.query({
        datasetId: dataset.id,
        timeDimensions: [
          { field: "occurred_at", grain: "week", as: "period", weekStart },
        ],
        metrics: [{ op: "sum", field: "amount", as: "total" }],
        filters: [{ field: "scenario", op: "eq", value: "year" }],
      });
      assert.deepEqual(result.rows, [
        { period: starts[weekStart - 1] + " 00:00:00", total: 70 },
      ]);
    }
    const dashboard = await admin.createDashboard({
      title: "Sunday weeks",
      charts: [
        {
          id: "week",
          title: "Weeks",
          type: "table",
          query: {
            datasetId: dataset.id,
            timeDimensions: [
              {
                field: "occurred_at",
                grain: "week",
                as: "period",
                weekStart: 7,
              },
            ],
            metrics: [{ op: "sum", field: "amount", as: "total" }],
            filters: [{ field: "scenario", op: "eq", value: "spring_week" }],
            orderBy: [{ field: "period", direction: "asc" }],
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
          headers: { ...options?.headers, Origin: "https://host.example" },
        }),
    });
    assert.deepEqual((await viewer.queryChart(dashboard.id, "week")).rows, [
      { period: "2026-03-08 00:00:00", total: 3 },
      { period: "2026-03-15 00:00:00", total: 12 },
    ]);
    const exported = await viewer.exportChart(dashboard.id, "week");
    assert.ok(exported.content.includes("2026-03-08"));
    assert.ok(!exported.content.includes("99999"));
    await assert.rejects(
      admin.query({
        datasetId: dataset.id,
        timeDimensions: [
          {
            field: "occurred_at",
            grain: "week",
            as: "period",
            weekStart: 7,
            timezone: "America/New_York",
          },
        ],
      }),
      (e: unknown) => e instanceof ApiError && e.code === "UNSUPPORTED_QUERY",
    );
  } finally {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});

test("week start is bounded, applies only to weeks, and prior metadata remains readable", () => {
  for (const weekStart of [0, 8, 1.5, "7", null])
    assert.equal(
      querySchema.safeParse({
        datasetId: "d",
        timeDimensions: [{ field: "t", grain: "week", as: "w", weekStart }],
      }).success,
      false,
    );
  assert.equal(
    querySchema.safeParse({
      datasetId: "d",
      timeDimensions: [{ field: "t", grain: "day", as: "w", weekStart: 7 }],
    }).success,
    false,
  );
  assert.equal(
    parseMetadata({
      schemaVersion: 8,
      connections: [],
      datasets: [],
      dashboards: [],
    }).schemaVersion,
    17,
  );
});
