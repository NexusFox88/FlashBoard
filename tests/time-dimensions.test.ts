import { assertPagination } from "./assert-pagination.js";
import { assertExclusions } from "./assert-exclusions.js";
import { assertAggregates } from "./assert-aggregates.js";
import { assertNullOrdering } from "./assert-null-order.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { compileQuery } from "../apps/server/src/data/structured-query.js";
import { querySchema } from "@flash_board/schema";
import { createClient } from "@flash_board/client";

test("time dimensions reject SQL fragments, unregistered fields and duplicate output aliases", () => {
  const ds = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "public",
    table: "events",
    columns: ["occurred_at", "amount"],
  };
  assert.equal(
    querySchema.safeParse({
      datasetId: "d",
      timeDimensions: [
        {
          field: "occurred_at",
          grain: "month'); DROP TABLE events; --",
          as: "period",
        },
      ],
    }).success,
    false,
  );
  assert.throws(() =>
    compileQuery(
      {
        datasetId: "d",
        timeDimensions: [{ field: "unknown", grain: "month", as: "period" }],
      },
      ds,
    ),
  );
  assert.throws(() =>
    compileQuery(
      {
        datasetId: "d",
        timeDimensions: [{ field: "occurred_at", grain: "month", as: "total" }],
        metrics: [{ field: "amount", op: "sum", as: "total" }],
      },
      ds,
    ),
  );
  const compiled = compileQuery(
    {
      datasetId: "d",
      timeDimensions: [{ field: "occurred_at", grain: "month", as: "period" }],
      metrics: [{ field: "amount", op: "sum", as: "total" }],
      orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
    },
    ds,
  );
  assert.equal(compiled.values[0], "month");
  assert.match(
    compiled.text,
    /date_trunc\(\$1::text, "occurred_at"::timestamptz, 'UTC'\)/,
  );
});

test(
  "real timestamp buckets use UTC boundaries, preserve null and enforce embed tenant filters",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-time-"));
    const token = randomBytes(32).toString("hex");
    const server = await createServer({
      adminToken: token,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      dataDir: dir,
      publicAppUrl: "http://localhost:4173",
      port: 0,
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const client = createClient({ baseUrl, token });
      const connection = await client.createConnection({
        name: "Timestamp fixture",
        connectionString: process.env.TEST_DATABASE_URL!,
      });
      const ds = await client.createDataset({
        name: "Events",
        connectionId: connection.id,
        schema: "public",
        table: "time_events",
        columns: ["occurred_at", "amount", "tenant_id"],
      });
      assert.equal((await client.checkDataset(ds.id)).status, "ok");
      await assertNullOrdering(client, ds.id);
      await assertExclusions(client, baseUrl, ds.id, "tenant_id");
      await assertPagination(client, baseUrl, ds.id, "tenant_id");
      await assertAggregates(client, baseUrl, ds.id, "tenant_id", {
        sum: 105,
        dates: 4,
      });
      const dashboard = await client.createDashboard({
        title: "Monthly revenue",
        filters: [
          { field: "occurred_at", label: "Since", type: "text", op: "gte" },
        ],
        charts: [
          {
            id: "trend",
            title: "Month",
            type: "line",
            x: "period",
            y: "total",
            query: {
              datasetId: ds.id,
              timeDimensions: [
                { field: "occurred_at", grain: "month", as: "period" },
              ],
              metrics: [{ field: "amount", op: "sum", as: "total" }],
              orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
            },
          },
        ],
      });
      const session = await client.createEmbed(dashboard.id, {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      const viewer = createClient({
        baseUrl,
        token: session.token,
        fetch: (url, init) => {
          const headers = new Headers(init?.headers);
          headers.set("Origin", "http://localhost:4173");
          return fetch(url, { ...init, headers });
        },
      });
      const monthly = await viewer.queryChart(dashboard.id, "trend");
      assert.deepEqual(
        monthly.rows.map((r) => [r.period, Number(r.total)]),
        [
          ["2026-02-01T00:00:00.000Z", 60],
          ["2026-03-01T00:00:00.000Z", 40],
          [null, 5],
        ],
      );
      const march = await viewer.queryChart(dashboard.id, "trend", [
        { field: "occurred_at", op: "gte", value: "2026-03-01T00:00:00Z" },
      ]);
      assert.deepEqual(
        march.rows.map((r) => [r.period, Number(r.total)]),
        [["2026-03-01T00:00:00.000Z", 40]],
      );
      for (const [grain, count] of [
        ["hour", 5],
        ["day", 4],
        ["week", 4],
        ["quarter", 2],
        ["year", 2],
      ] as const) {
        const result = await client.query({
          datasetId: ds.id,
          timeDimensions: [{ field: "occurred_at", grain, as: "period" }],
          metrics: [{ field: "amount", op: "sum", as: "total" }],
          filters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
        });
        assert.equal(result.rowCount, count, grain);
        assert.equal(
          result.rows.reduce((n, r) => n + Number(r.total), 0),
          105,
        );
      }
      const projected = await client.query({
        datasetId: ds.id,
        timeDimensions: [
          { field: "occurred_at", grain: "month", as: "period" },
        ],
        filters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      assert.equal(projected.rowCount, 5);
      assert.deepEqual(projected.columns, ["period"]);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
