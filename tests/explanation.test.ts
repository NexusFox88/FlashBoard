import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createClient, ApiError } from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";

for (const engine of ["sqlite", "duckdb"] as const)
  for (const sql of [false, true])
    test(
      `${engine}/${sql ? "sql" : "table"}: opt-in explanations match executed semantic graph without policy or SQL disclosure`,
      { skip: sql && !process.env.SQL_PYTHON },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-explain-"));
        const source = join(dir, `source.${engine}`);
        const fixture =
          "CREATE TABLE internal_order_table(id INTEGER,tenant TEXT,country TEXT,amount INTEGER,status TEXT); INSERT INTO internal_order_table VALUES(1,'private-tenant-alpha','US',10,'private-paid-status'),(2,'private-tenant-alpha','US',20,'private-paid-status'),(3,'private-tenant-alpha','US',900,'refunded'),(1,'private-tenant-beta','US',99999,'private-paid-status');";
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
          adminToken: "explain-administrator-private-token-32",
          tokenSecret: "explain-signature-private-secret-32",
          connectionKey: Buffer.alloc(32, 8).toString("base64"),
          sqlPython: process.env.SQL_PYTHON,
        };
        const server = await createServer(config);
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        try {
          const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
          const admin = createClient({ baseUrl, token: config.adminToken });
          const connection = await admin.createConnection({
            name: "private-connection-name",
            connectionString: `${engine}://${source}`,
          });
          const dataset = await admin.createDataset({
            name: "Published orders",
            connectionId: connection.id,
            columns: ["id", "tenant", "country", "amount", "status"],
            ...(sql
              ? {
                  sql: {
                    text: "SELECT id,tenant,country,amount,status FROM internal_order_table WHERE tenant=:secret_identity_parameter",
                    parameters: [
                      {
                        name: "secret_identity_parameter",
                        type: "string" as const,
                        source: "identity" as const,
                      },
                    ],
                  },
                  validation: {
                    identity: {
                      secret_identity_parameter: "private-tenant-alpha",
                    },
                  },
                }
              : { schema: "main", table: "internal_order_table" }),
          });
          const view = await admin.createSemanticView({
            name: "Order metrics",
            description: "private-view-description",
            datasetId: dataset.id,
            grain: { kind: "rows", keys: ["tenant", "id"] },
            dimensions: [
              {
                field: "country",
                label: "Country",
                type: "string",
                filterable: true,
              },
              { field: "id", label: "Order", type: "number", filterable: true },
            ],
            where: { field: "status", op: "eq", value: "private-paid-status" },
            metrics: [
              {
                id: "revenue",
                label: "Revenue",
                kind: "aggregate",
                op: "sum",
                field: "amount",
                filters: [
                  { field: "status", op: "eq", value: "private-paid-status" },
                ],
              },
              { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
              {
                id: "average",
                label: "Average order",
                description: "Average billed amount.",
                kind: "ratio",
                numerator: "revenue",
                denominator: "orders",
              },
              {
                id: "unused",
                label: "Private unused metric",
                description: "never-publish-unselected-description",
                kind: "aggregate",
                op: "max",
                field: "amount",
              },
            ],
          });
          const chart = {
            id: "average",
            title: "Average order",
            type: "bar" as const,
            x: "country",
            y: "average",
            showExplanation: true,
            query: {
              datasetId: dataset.id,
              dimensions: ["country"],
              semantic: { viewId: view.id, metrics: ["average"] },
            },
            drilldown: {
              dimensions: [],
              details: {
                columns: ["id", "amount"],
                orderBy: [{ field: "id", direction: "asc" as const }],
                limit: 1,
              },
            },
          };
          const dashboard = await admin.createDashboard({
            title: "Published metrics",
            filters: [{ field: "country", label: "Country", type: "text" }],
            charts: [
              chart,
              { ...chart, id: "private", showExplanation: false },
            ],
          });
          const session = await admin.createEmbed(dashboard.id, {
            allowedOrigins: ["https://host.example"],
            ...(sql
              ? {
                  identity: {
                    [dataset.id]: {
                      secret_identity_parameter: "private-tenant-alpha",
                    },
                  },
                }
              : {
                  rowFilters: [
                    {
                      field: "tenant",
                      op: "eq",
                      value: "private-tenant-alpha",
                    },
                  ],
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
          assert.equal(
            (await viewer.queryChart(dashboard.id, "average")).explanation,
            undefined,
          );
          assert.equal(
            (
              await viewer.queryChart(dashboard.id, "private", [], {
                explain: true,
              })
            ).explanation,
            undefined,
          );
          const result = await viewer.queryChart(
            dashboard.id,
            "average",
            [{ field: "country", op: "eq", value: "US" }],
            { explain: true },
          );
          assert.equal(Number(result.rows[0].average), 15);
          const info = result.explanation!;
          assert.equal(info.source.kind, sql ? "sql" : "table");
          assert.deepEqual(info.source.dataset, {
            id: dataset.id,
            name: "Published orders",
            version: 1,
          });
          assert.equal(info.source.semanticView?.version, 1);
          assert.deepEqual(
            info.metrics.map((m) => m.id),
            ["revenue", "orders", "average"],
          );
          assert.equal(info.metrics[0].conditional, true);
          assert.equal(info.metrics[2].formula, "Revenue ÷ Orders");
          assert.deepEqual(info.metrics[2].dependencies, ["revenue", "orders"]);
          assert.equal(info.selection.fixedConditions, true);
          assert.deepEqual(info.selection.filters, [
            { field: "country", op: "eq", value: "US" },
          ]);
          assert.equal(info.execution.dataUpdatedAt, null);
          const audit = await admin.listAudit();
          assert.ok(
            audit.events.some(
              (e) =>
                e.requestId === info.execution.requestId &&
                e.action === "query.execute" &&
                e.outcome === "success",
            ),
          );
          assert.match(info.execution.requestId, /^[0-9a-f-]{36}$/);
          assert.ok(
            Date.parse(info.execution.completedAt) >=
              Date.parse(info.execution.startedAt),
          );
          assert.ok(info.execution.durationMs >= 0);
          assert.deepEqual(info.page, {
            offset: 0,
            limit: 1000,
            returned: 1,
            truncated: false,
          });
          const serialized = JSON.stringify(info);
          for (const secret of [
            "private-tenant",
            "private-paid",
            "internal_order_table",
            "secret_identity_parameter",
            "private-view-description",
            "never-publish",
            "private-connection",
            source,
            session.token,
            config.adminToken,
          ])
            assert.ok(!serialized.includes(secret), secret);
          const other = await admin.createConnection({
            name: "Another workspace",
            connectionString: `${engine}://${source}`,
          });
          const outsider = await admin.createServiceCredential({
            name: "Outside author",
            scopes: [
              "datasets:read",
              "queries:execute",
              "dashboards:read",
              "releases:read",
            ],
            connectionIds: [other.id],
            expiresIn: 600,
          });
          await assert.rejects(
            createClient({ baseUrl, token: outsider.token }).getChartTrace(
              info.execution.requestId,
            ),
            (e: unknown) =>
              e instanceof ApiError &&
              e.status === 403 &&
              !/Published orders|Order metrics|average/.test(e.message),
          );
          await assert.rejects(
            admin.getChartTrace(
              (
                await viewer.queryChart(dashboard.id, "private", [], {
                  explain: true,
                })
              ).execution!.requestId,
            ),
            { status: 404 },
          );
          const detail = await viewer.queryChart(dashboard.id, "average", [], {
            explain: true,
            drill: { values: ["US"], details: true },
            page: 1,
          });
          assert.deepEqual(
            detail.rows.map((r) => [Number(r.id), Number(r.amount)]),
            [[2, 20]],
          );
          assert.deepEqual(detail.explanation?.metrics, []);
          assert.equal(detail.explanation?.output, "source_rows");
          assert.equal(detail.explanation?.page.offset, 1);
          const csv = await viewer.exportChart(dashboard.id, "average", [], {
            explain: true,
          });
          assert.ok(!csv.content.includes("source"));
          await assert.rejects(
            viewer.listDatasets(),
            (e: unknown) => e instanceof ApiError && e.status === 403,
          );
          await assert.rejects(
            viewer.getSemanticView(view.id),
            (e: unknown) => e instanceof ApiError && e.status === 403,
          );
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          const editor = await admin.createServiceCredential({
            name: "Dashboard-only editor",
            scopes: ["dashboards:write"],
            connectionIds: [connection.id],
            expiresIn: 600,
          });
          const limited = createClient({ baseUrl, token: editor.token });
          await assert.rejects(
            limited.createDashboard({
              title: "Unauthorized publication",
              charts: [chart],
            }),
            (e: unknown) =>
              e instanceof ApiError && e.code === "INSUFFICIENT_SCOPE",
          );
          const plain = await limited.createDashboard({
            title: "Ordinary chart",
            charts: [{ ...chart, showExplanation: false }],
          });
          assert.ok(plain.id);
          assert.equal(snapshot.schemaVersion, 26);
          assert.throws(() =>
            parseMetadata({ ...snapshot, schemaVersion: 20 }),
          );
          await admin.revokeEmbeds(dashboard.id);
          await assert.rejects(
            viewer.queryChart(dashboard.id, "average", [], { explain: true }),
          );
        } finally {
          server.close();
          await once(server, "close");
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
