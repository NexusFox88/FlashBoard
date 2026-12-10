import { assertPagination } from "./assert-pagination.js";
import { assertExclusions } from "./assert-exclusions.js";
import { assertAggregates } from "./assert-aggregates.js";
import { assertNullOrdering } from "./assert-null-order.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";

const uri = process.env.TEST_CLICKHOUSE_URL;
test(
  "real ClickHouse catalog, time buckets, scoped filtering and export",
  { skip: !uri },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-clickhouse-"));
    const config = {
      dataDir: join(dir, "metadata"),
      port: 0,
      publicAppUrl: "http://localhost:4173",
      adminToken: randomBytes(32).toString("hex"),
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
    };
    const server = await createServer(config);
    try {
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const client = createClient({ baseUrl, token: config.adminToken });
      assert.ok(
        (await client.listConnectors()).some((c) => c.id === "clickhouse"),
      );
      await assert.rejects(
        client.createConnection({
          name: "Unknown",
          connectionString: "unregistered://secret",
        }),
        (e: unknown) =>
          e instanceof ApiError && e.code === "UNSUPPORTED_CONNECTOR",
      );
      const connection = await client.createConnection({
        name: "Embedded warehouse",
        connectionString: uri!,
      });
      await client.testConnection(connection.id);
      assert.ok(
        (await client.catalog(connection.id)).tables.some(
          (t) => t.name === "events",
        ),
      );
      const typed = await client.createDataset({
        name: "Precision",
        connectionId: connection.id,
        schema: "flashboard_fixture",
        table: "typed_values",
        columns: ["id", "precise", "enabled", 'odd"\\field'],
      });
      const precise = await client.query({
        datasetId: typed.id,
        filters: [
          { field: "enabled", op: "eq", value: true },
          { field: "id", op: "eq", value: "9007199254740993" },
        ],
      });
      assert.equal(precise.rowCount, 1);
      assert.equal(precise.rows[0].id, "9007199254740993");
      assert.equal(precise.rows[0].precise, "12345678901234567890.123456789");
      assert.equal(precise.rows[0]['odd"\\field'], "quoted value");
      const { createClient: createClickHouse, ClickHouseLogLevel } =
        await import("@clickhouse/client");
      const source = new URL(uri!);
      const reader = createClickHouse({
        log: { level: ClickHouseLogLevel.OFF },
        url: `http://${source.host}`,
        username: decodeURIComponent(source.username),
        password: decodeURIComponent(source.password),
      });
      try {
        await assert.rejects(
          reader.command({
            query:
              "INSERT INTO flashboard_fixture.events VALUES ('US', 1, NULL, 'forbidden')",
          }),
          /readonly|read.?only|privilege/i,
        );
      } finally {
        await reader.close();
      }
      const dataset = await client.createDataset({
        name: "Events",
        connectionId: connection.id,
        schema: "flashboard_fixture",
        table: "events",
        columns: ["country", "amount", "occurred_at", "tenant"],
      });
      assert.equal((await client.checkDataset(dataset.id)).status, "ok");
      await assertNullOrdering(client, dataset.id);
      await assertExclusions(client, baseUrl, dataset.id, "tenant");
      await assertPagination(client, baseUrl, dataset.id, "tenant");
      await assertAggregates(client, baseUrl, dataset.id, "tenant", {
        sum: 3050,
        dates: 2,
      });
      const saved = await client.createDashboard({
        title: "Revenue",
        filters: [{ field: "country", type: "text", label: "Country" }],
        charts: [
          {
            id: "monthly",
            title: "Monthly",
            type: "line",
            x: "period",
            y: "total",
            query: {
              datasetId: dataset.id,
              timeDimensions: [
                { field: "occurred_at", grain: "month", as: "period" },
              ],
              filters: [{ field: "occurred_at", op: "neq", value: null }],
              metrics: [{ field: "amount", op: "sum", as: "total" }],
              orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
            },
          },
        ],
      });
      const session = await client.createEmbed(saved.id, {
        allowedOrigins: [config.publicAppUrl],
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      });
      const viewer = createClient({
        baseUrl,
        token: session.token,
        fetch: (url, init) => {
          const headers = new Headers(init?.headers);
          headers.set("Origin", config.publicAppUrl);
          return fetch(url, { ...init, headers });
        },
      });
      const result = await viewer.queryChart(saved.id, "monthly");
      assert.equal(result.rows.length, 2);
      assert.equal(
        result.rows.reduce((sum, r) => sum + Number(r.total), 0),
        3000,
      );
      assert.match(String(result.rows[0].period), /^2026-01-01/);
      const filtered = await viewer.queryChart(saved.id, "monthly", [
        { field: "country", op: "eq", value: "US" },
      ]);
      assert.equal(Number(filtered.rows[0].total), 1200);
      assert.equal(
        (
          await viewer.queryChart(saved.id, "monthly", [
            { field: "country", op: "eq", value: "US' OR 1=1 --" },
          ])
        ).rowCount,
        0,
      );
      for (const [grain, expected] of [
        ["hour", "2026-01-31 23:00:00"],
        ["day", "2026-01-31 00:00:00"],
        ["week", "2026-01-26 00:00:00"],
        ["quarter", "2026-01-01 00:00:00"],
        ["year", "2026-01-01 00:00:00"],
      ] as const) {
        const grouped = await client.query({
          datasetId: dataset.id,
          timeDimensions: [{ field: "occurred_at", grain, as: "period" }],
          metrics: [{ field: "amount", op: "sum", as: "total" }],
          filters: [
            { field: "tenant", op: "eq", value: "alpha" },
            { field: "occurred_at", op: "neq", value: null },
          ],
          orderBy: [{ field: "period", direction: "asc", nulls: "last" }],
        });
        assert.equal(grouped.rows[0].period, `${expected}.000`);
        assert.equal(
          grouped.rows.reduce((sum, r) => sum + Number(r.total), 0),
          3000,
        );
      }
      const nulls = await client.query({
        datasetId: dataset.id,
        filters: [{ field: "occurred_at", op: "eq", value: null }],
      });
      assert.equal(nulls.rowCount, 1);
      assert.equal(nulls.rows[0].occurred_at, null);
      const limited = await client.query({ datasetId: dataset.id, limit: 1 });
      assert.equal(limited.rowCount, 1);
      assert.equal(limited.truncated, true);
      const exported = await viewer.exportChart(saved.id, "monthly");
      assert.ok(!exported.content.includes("99000"));
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test("ClickHouse URIs reject arbitrary settings, fragments and missing databases", async () => {
  const { ClickHouseExecutor } = await import(
    "../apps/server/src/data/clickhouse.js"
  );
  const executor = new ClickHouseExecutor();
  for (const uri of [
    "clickhouse://user:secret@localhost/db?multipleStatements=true",
    "clickhouse://user:secret@localhost/db?readonly=0",
    "clickhouse://user:secret@localhost/db#secret",
    "clickhouse://user:secret@localhost/",
  ]) {
    assert.throws(
      () => executor.validateConnection(uri),
      (e: unknown) =>
        !String(e).includes("secret") && String(e).includes("Use clickhouse"),
    );
  }
});
