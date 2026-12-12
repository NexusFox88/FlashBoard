import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import { dashboardInputSchema } from "@flash_board/schema";
import type { AddressInfo } from "node:net";

const connectionString = process.env.TEST_DATABASE_URL;
test(
  "real PostgreSQL → agent API → scoped interactive dashboard",
  { skip: !connectionString },
  async (t) => {
    const dataDir = await mkdtemp(join(tmpdir(), "flashboard-integration-"));
    const adminToken = randomBytes(32).toString("hex");
    const config = {
      adminToken,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      dataDir,
      publicAppUrl: "http://localhost:4173",
      port: 0,
    };
    const server = await createServer(config);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = createClient({ baseUrl, token: adminToken });
    const origin = "http://localhost:4173";
    const embedClient = (token: string, from = origin) =>
      createClient({
        baseUrl,
        token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init?.headers)),
              Origin: from,
            },
          }),
      });
    try {
      const conn = await client.createConnection({
        name: "Actual local PostgreSQL fixture",
        connectionString: connectionString!,
      });
      await t.test(
        "connection tested, catalog discovered, secrets redacted",
        async () => {
          assert.deepEqual(await client.testConnection(conn.id), { ok: true });
          const catalog = await client.catalog(conn.id);
          assert.ok(
            catalog.tables.some(
              (x) => x.schema === "public" && x.name === "sales",
            ),
          );
          assert.equal(
            JSON.stringify(await client.listConnections()).includes(
              "local-fixture-only",
            ),
            false,
          );
          const files = await import("node:fs/promises");
          const metadataFiles = await files.readdir(dataDir);
          assert.ok(metadataFiles.length > 0);
          for (const file of metadataFiles) {
            const body = await readFile(join(dataDir, file), "utf8");
            assert.equal(body.includes(connectionString!), false);
          }
        },
      );
      const dataset = await client.createDataset({
        name: "Sales",
        connectionId: conn.id,
        schema: "public",
        table: "sales",
        columns: ["country", "month", "revenue", "tenant_id"],
      });
      await t.test("catalog registration rejects missing column", async () => {
        await assert.rejects(
          client.createDataset({
            name: "Bad",
            connectionId: conn.id,
            schema: "public",
            table: "sales",
            columns: ["does_not_exist"],
          }),
          ApiError,
        );
      });
      const definition = dashboardInputSchema.parse({
        title: "Sales overview",
        description: "Real PostgreSQL fixture",
        filters: [{ field: "country", label: "Country", type: "text" }],
        charts: [
          {
            id: "revenue",
            title: "Revenue by country",
            type: "bar",
            x: "country",
            y: "revenue",
            query: {
              datasetId: dataset.id,
              dimensions: ["country"],
              metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
              orderBy: [{ field: "country", direction: "asc" }],
            },
          },
          {
            id: "rows",
            title: "Sales detail",
            type: "table",
            query: {
              datasetId: dataset.id,
              dimensions: ["country", "month", "revenue", "tenant_id"],
              limit: 100,
            },
          },
        ],
      });
      const dashboard = await client.createDashboard(definition);
      const session = await client.createEmbed(dashboard.id, {
        allowedOrigins: [origin],
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      const viewer = embedClient(session.token);
      await t.test("embed can read only its dashboard and tenant", async () => {
        assert.equal(
          (await viewer.getDashboard(dashboard.id)).id,
          dashboard.id,
        );
        const result = await viewer.queryChart(dashboard.id, "revenue");
        const values = Object.fromEntries(
          result.rows.map((x) => [x.country, Number(x.revenue)]),
        );
        assert.deepEqual(values, { CN: 2400, US: 3000 });
        assert.equal(
          result.rows.some((x) => Number(x.revenue) > 10000),
          false,
        );
      });
      await t.test(
        "filter interaction remains inside signed row restriction",
        async () => {
          const result = await viewer.queryChart(dashboard.id, "rows", [
            { field: "country", op: "eq", value: "US" },
          ]);
          assert.equal(result.rowCount, 2);
          assert.ok(
            result.rows.every(
              (x) => x.tenant_id === "alpha" && x.country === "US",
            ),
          );
          await assert.rejects(
            viewer.queryChart(dashboard.id, "rows", [
              { field: "tenant_id", op: "eq", value: "beta" },
            ]),
            ApiError,
          );
        },
      );
      await t.test(
        "SQL injection value is data, unknown fields rejected",
        async () => {
          const empty = await viewer.queryChart(dashboard.id, "rows", [
            { field: "country", op: "eq", value: "US' OR 1=1 --" },
          ]);
          assert.equal(empty.rowCount, 0);
          await assert.rejects(
            client.query({
              datasetId: dataset.id,
              dimensions: ["country; DROP TABLE sales"],
            }),
            ApiError,
          );
        },
      );
      await t.test(
        "embed cannot query arbitrarily, mint, or list secrets",
        async () => {
          await assert.rejects(
            viewer.query({ datasetId: dataset.id, dimensions: ["country"] }),
            ApiError,
          );
          await assert.rejects(viewer.listConnections(), ApiError);
          await assert.rejects(
            viewer.createEmbed(dashboard.id, { allowedOrigins: [origin] }),
            ApiError,
          );
        },
      );
      await t.test(
        "wrong origin, missing origin, tampering and other dashboard denied",
        async () => {
          await assert.rejects(
            embedClient(session.token, "https://attacker.invalid").getDashboard(
              dashboard.id,
            ),
            ApiError,
          );
          await assert.rejects(
            createClient({ baseUrl, token: session.token }).getDashboard(
              dashboard.id,
            ),
            ApiError,
          );
          await assert.rejects(
            embedClient(session.token + "x").getDashboard(dashboard.id),
            ApiError,
          );
          const other = await client.createDashboard({
            ...definition,
            title: "Other",
          });
          await assert.rejects(viewer.getDashboard(other.id), ApiError);
        },
      );
      await t.test(
        "query limit reports truncation without extra rows",
        async () => {
          const result = await client.query({
            datasetId: dataset.id,
            dimensions: ["country", "month", "revenue"],
            limit: 2,
          });
          assert.equal(result.rows.length, 2);
          assert.equal(result.truncated, true);
        },
      );
      await t.test(
        "invalid dashboard and unsigned filter field rejected",
        async () => {
          assert.equal(
            dashboardInputSchema.safeParse({
              ...definition,
              charts: [definition.charts[0], definition.charts[0]],
            }).success,
            false,
          );
          await assert.rejects(
            client.createEmbed(dashboard.id, {
              allowedOrigins: [origin],
              rowFilters: [{ field: "missing", op: "eq", value: "alpha" }],
            }),
            ApiError,
          );
        },
      );
      await t.test(
        "dashboard update revokes old embed capability",
        async () => {
          await new Promise((r) => setTimeout(r, 2));
          await client.updateDashboard(
            dashboard.id,
            {
              ...definition,
              title: "Updated",
            },
            {
              expectedVersion: (
                await client.getAssetRevision("dashboard", dashboard.id)
              ).version,
            },
          );
          await assert.rejects(viewer.getDashboard(dashboard.id), ApiError);
        },
      );
      await t.test("expired capability denied", async () => {
        const short = await client.createEmbed(dashboard.id, {
          allowedOrigins: [origin],
          expiresIn: 1,
        });
        await new Promise((r) => setTimeout(r, 1100));
        await assert.rejects(
          embedClient(short.token).getDashboard(dashboard.id),
          ApiError,
        );
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
      await rm(dataDir, { recursive: true, force: true });
    }
  },
);
