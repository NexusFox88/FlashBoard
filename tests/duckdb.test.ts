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
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";

test("real DuckDB catalog, aggregates, time buckets and scoped embedding use default connector routing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-duckdb-"));
  const path = join(dir, "analytics.duckdb");
  const instance = await DuckDBInstance.create(path);
  const writer = await instance.connect();
  await writer.run(
    "CREATE TABLE events (country VARCHAR, amount DECIMAL(18,2), occurred_at TIMESTAMP, tenant VARCHAR); INSERT INTO events VALUES ('US',1200,'2026-01-01','alpha'),('CN',1800,'2026-02-01','alpha'),('US',99000,'2026-02-01','beta'),('US',0,NULL,'alpha')",
  );
  writer.closeSync();
  instance.closeSync();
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
    assert.ok((await client.listConnectors()).some((c) => c.id === "duckdb"));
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
      connectionString: "duckdb://" + path,
    });
    assert.equal(
      (await client.getConnectionConnector(connection.id)).id,
      "duckdb",
    );
    await client.testConnection(connection.id);
    assert.ok(
      (await client.catalog(connection.id)).tables.some(
        (t) => t.name === "events",
      ),
    );
    const dataset = await client.createDataset({
      name: "Events",
      connectionId: connection.id,
      schema: "main",
      table: "events",
      columns: ["country", "amount", "occurred_at", "tenant"],
    });
    assert.equal((await client.checkDataset(dataset.id)).status, "ok");
    await assertNullOrdering(client, dataset.id);
    await assertExclusions(client, baseUrl, dataset.id, "tenant");
    await assertPagination(client, baseUrl, dataset.id, "tenant");
    await assertAggregates(client, baseUrl, dataset.id, "tenant", {
      sum: 3000,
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
    const limited = await client.query({ datasetId: dataset.id, limit: 1 });
    assert.equal(limited.rowCount, 1);
    assert.equal(limited.truncated, true);
    const exported = await viewer.exportChart(saved.id, "monthly");
    assert.ok(!exported.content.includes("99000"));
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
