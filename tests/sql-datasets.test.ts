import { sqlTestRuntime, fileSourceUri } from "./sql-test-runtime.js";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError, type DatasetInput } from "@flash_board/client";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { createAuthenticatedSessionHandler } from "../packages/cli/templates/authenticated-session.mjs";

const python = process.env.SQL_PYTHON;
const skip = !python && "Set SQL_PYTHON to the pinned SQLGlot environment";
const denied = (code: string) => (e: unknown) =>
  e instanceof ApiError && e.code === code;
const tenantA = "alpha-identity-sample-never-persist";
const tenantB = "beta-identity-sample-never-persist";
const sourceSql = `WITH scoped AS (
 SELECT o.id, o.amount, c.industry FROM orders o JOIN customers c
 ON o.customer_id=c.id AND o.tenant=c.tenant WHERE o.tenant=:tenant
) SELECT id, industry, amount, SUM(amount) OVER () AS total
FROM scoped WHERE amount >= :minimum`;

for (const engine of ["sqlite", "duckdb"] as const)
  for (const metadataBackend of ["json", "sqlite"] as const) {
    test(
      `${engine}/${metadataBackend}: SQL dataset lifecycle, signed identity, outer bindings, authenticated host, export and restart`,
      { skip },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-sql-datasets-"));
        const source = join(dir, `source.${engine}`);
        const fixture = `CREATE TABLE orders(id INTEGER, customer_id INTEGER, tenant TEXT, amount INTEGER);
      CREATE TABLE customers(id INTEGER, tenant TEXT, industry TEXT);
      INSERT INTO orders VALUES (1,1,'${tenantA}',10),(2,1,'${tenantA}',20),(1,1,'${tenantB}',900);
      INSERT INTO customers VALUES (1,'${tenantA}','software'),(1,'${tenantB}','private');`;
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
          dataDir: join(dir, "state"),
          metadataBackend,
          sqlPython: python,
          ...sqlTestRuntime(),
          adminToken: "sql-dataset-synthetic-admin-token",
          tokenSecret: "sql-dataset-synthetic-signing-token",
          connectionKey: Buffer.alloc(32, 7).toString("base64"),
          port: 0,
        };
        let server = await createServer(config);
        const start = async () => {
          server.listen(0, "127.0.0.1");
          await once(server, "listening");
          return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        };
        const stop = async () => {
          server.close();
          await once(server, "close");
        };
        let baseUrl = await start();
        let admin = createClient({ baseUrl, token: config.adminToken });
        const viewer = (token: string) =>
          createClient({
            baseUrl,
            token,
            fetch: (url, options) =>
              fetch(url, {
                ...options,
                headers: {
                  ...options?.headers,
                  Origin: "https://renderer.example",
                },
              }),
          });
        try {
          const connection = await admin.createConnection({
            name: "SQL business source",
            connectionString: fileSourceUri(engine, source),
          });
          const definition: DatasetInput = {
            name: "Orders with customer industry",
            connectionId: connection.id,
            columns: ["id", "industry", "amount", "total"],
            sql: {
              text: sourceSql,
              parameters: [
                { name: "tenant", source: "identity", type: "string" },
                { name: "minimum", source: "user", type: "number" },
              ],
            },
            validation: {
              values: { minimum: 0 },
              identity: { tenant: tenantA },
            },
          };
          const modeler = await admin.createServiceCredential({
            name: "Model only",
            scopes: ["datasets:write"],
            connectionIds: [connection.id],
            expiresIn: 300,
          });
          await assert.rejects(
            createClient({ baseUrl, token: modeler.token }).createDataset(
              definition,
            ),
            denied("INSUFFICIENT_SCOPE"),
          );
          const saved = await admin.createDataset(definition);
          assert.equal(saved.sql?.text, sourceSql);
          assert.equal(Object.hasOwn(saved, "validation"), false);
          const revision = await admin.getAssetRevision("dataset", saved.id);
          assert.equal(revision.version, 1);
          const check = await admin.checkDataset(
            saved.id,
            definition.validation,
          );
          assert.equal(check.status, "ok");
          assert.deepEqual(check.missingColumns, []);
          const query = {
            datasetId: saved.id,
            parameters: { minimum: 0 },
            orderBy: [{ field: "id", direction: "asc" as const }],
          };
          await assert.rejects(
            admin.query(query),
            denied("SQL_PARAMETER_REQUIRED"),
          );
          await assert.rejects(
            admin.query({
              ...query,
              parameters: { minimum: 0, tenant: tenantB },
              identity: { tenant: tenantA },
            }),
            denied("SQL_PARAMETER_SOURCE"),
          );
          const first = await admin.query({
            ...query,
            identity: { tenant: tenantA },
          });
          assert.deepEqual(
            first.rows.map((r) => [
              Number(r.id),
              Number(r.amount),
              Number(r.total),
            ]),
            [
              [1, 10, 30],
              [2, 20, 30],
            ],
          );
          // Conditional aggregate binds appear before FROM, source binds inside FROM,
          // and filters/page binds after FROM. Anonymous-placeholder engines must not swap them.
          const grouped = await admin.query({
            datasetId: saved.id,
            parameters: { minimum: 0 },
            identity: { tenant: tenantA },
            dimensions: ["industry"],
            metrics: [
              {
                op: "sum",
                field: "amount",
                as: "small",
                filters: [{ field: "amount", op: "eq", value: 10 }],
              },
            ],
            filters: [{ field: "industry", op: "eq", value: "software" }],
            limit: 5,
          });
          assert.deepEqual(
            grouped.rows.map((r) => [r.industry, Number(r.small)]),
            [["software", 10]],
          );
          const dash = await admin.createDashboard({
            title: "Customer analytics",
            charts: [{ id: "orders", title: "Orders", type: "table", query }],
            filters: [{ field: "industry", label: "Industry", type: "text" }],
          });
          await assert.rejects(
            admin.createDashboard({
              title: "Identity must never be saved in a chart",
              charts: [
                {
                  id: "unsafe",
                  title: "Unsafe",
                  type: "table",
                  query: {
                    ...query,
                    identity: { tenant: tenantB },
                  } as typeof query,
                },
              ],
            }),
            denied("VALIDATION_ERROR"),
          );
          await assert.rejects(
            admin.createEmbed(dash.id, {
              allowedOrigins: ["https://renderer.example"],
            }),
            denied("SQL_PARAMETER_REQUIRED"),
          );
          await assert.rejects(
            admin.createEmbed(dash.id, {
              allowedOrigins: ["https://renderer.example"],
              identity: { [saved.id]: { tenant: 1 } },
            }),
            denied("SQL_PARAMETER_TYPE"),
          );
          const mint = (tenant: string) =>
            admin.createEmbed(dash.id, {
              allowedOrigins: ["https://renderer.example"],
              identity: { [saved.id]: { tenant } },
            });
          const sessionA = await mint(tenantA),
            sessionB = await mint(tenantB);
          assert.equal(
            (await viewer(sessionA.token).queryChart(dash.id, "orders"))
              .rowCount,
            2,
          );
          assert.equal(
            Number(
              (await viewer(sessionB.token).queryChart(dash.id, "orders"))
                .rows[0].amount,
            ),
            900,
          );
          assert.equal(
            (await viewer(sessionA.token).queryChart(dash.id, "orders"))
              .rowCount,
            2,
            "no identity remains on a reused database context",
          );
          const overridden = await viewer(sessionA.token).queryChart(
            dash.id,
            "orders",
            [],
            { parameters: { minimum: 15 } },
          );
          assert.equal(overridden.rowCount, 1);
          assert.equal(Number(overridden.rows[0].total), 20);
          await assert.rejects(
            viewer(sessionA.token).queryChart(dash.id, "orders", [], {
              parameters: { tenant: tenantB },
            }),
            denied("SQL_PARAMETER_SOURCE"),
          );
          const tamper = await fetch(
            `${baseUrl}/api/dashboards/${dash.id}/charts/orders/query`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${sessionA.token}`,
                Origin: "https://renderer.example",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ identity: { tenant: tenantB } }),
            },
          );
          assert.equal(tamper.status, 400);
          const exportA = await viewer(sessionA.token).exportChart(
            dash.id,
            "orders",
            [],
            { parameters: { minimum: 15 } },
          );
          assert.equal(exportA.rowCount, 1);
          assert.ok(!exportA.content.includes("900"));
          // Use the standard generated host adapter: browser policy JSON is ignored.
          let loggedIn = true;
          const handler = createAuthenticatedSessionHandler({
            hostOrigin: "https://host.example",
            authenticate: async () =>
              loggedIn ? { id: "verified-alpha" } : null,
            authorize: async () => ({
              dashboardId: dash.id,
              rowFilters: [],
              identity: { [saved.id]: { tenant: tenantA } },
            }),
            issue: async (grant) =>
              admin.createEmbed(grant.dashboardId, {
                allowedOrigins: ["https://renderer.example"],
                rowFilters: grant.rowFilters,
                identity: grant.identity,
              }),
          });
          const hostResponse = await handler(
            new Request("https://host.example/api/session", {
              method: "POST",
              headers: { Origin: "https://host.example" },
              body: JSON.stringify({
                identity: { [saved.id]: { tenant: tenantB } },
              }),
            }),
          );
          assert.equal(hostResponse.status, 200);
          const hostSession = await hostResponse.json();
          const hostToken = new URLSearchParams(
            new URL(hostSession.url).hash.slice(1),
          ).get("token")!;
          assert.equal(
            (await viewer(hostToken).queryChart(dash.id, "orders")).rowCount,
            2,
          );
          loggedIn = false;
          assert.equal(
            (
              await handler(
                new Request("https://host.example/api/session", {
                  method: "POST",
                  headers: { Origin: "https://host.example" },
                }),
              )
            ).status,
            401,
          );
          const bad = { ...definition, columns: ["id", "industry", "total"] };
          // Table charts with implicit all-fields remain valid; a chart explicitly using amount must block removal.
          await admin.updateDashboard(
            dash.id,
            {
              title: dash.title,
              charts: [
                {
                  id: "orders",
                  title: "Orders",
                  type: "table",
                  query: {
                    ...query,
                    dimensions: ["id", "industry", "amount", "total"],
                  },
                },
              ],
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("dashboard", dash.id)
              ).version,
            },
          );
          await assert.rejects(
            admin.updateDataset(saved.id, bad, {
              expectedVersion: revision.version,
            }),
            denied("DATASET_IN_USE"),
          );
          const versionBefore = (
            await admin.getAssetRevision("dataset", saved.id)
          ).version;
          await assert.rejects(
            admin.updateDataset(
              saved.id,
              {
                ...definition,
                sql: {
                  ...definition.sql!,
                  parameters: [
                    { name: "tenant", source: "identity", type: "string" },
                    { name: "minimum", source: "identity", type: "number" },
                  ],
                },
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("dataset", saved.id)
                ).version,
              },
            ),
            denied("SQL_PARAMETER_SOURCE"),
          );
          const newDefinition = {
            ...definition,
            sql: {
              ...definition.sql!,
              text: sourceSql.replace(
                "o.tenant=:tenant",
                "o.tenant=:tenant AND o.amount >= 0",
              ),
            },
          };
          const activeBeforeUpdate = await mint(tenantA);
          await admin.updateDataset(saved.id, newDefinition, {
            expectedVersion: versionBefore,
          });
          await assert.rejects(
            viewer(activeBeforeUpdate.token).queryChart(dash.id, "orders"),
            denied("FORBIDDEN"),
          );
          await assert.rejects(
            admin.updateDataset(saved.id, definition, {
              expectedVersion: versionBefore,
            }),
            denied("REVISION_CONFLICT"),
          );
          const fresh = await mint(tenantA);
          assert.deepEqual(
            (await viewer(fresh.token).queryChart(dash.id, "orders")).rows.map(
              (r) => Number(r.amount),
            ),
            [10, 20],
          );
          const rotation = {
            connectionString: fileSourceUri(engine, source),
            sqlValidation: { [saved.id]: definition.validation! },
          };
          const connectorOnly = await admin.createServiceCredential({
            name: "Connection editor without SQL execution",
            scopes: ["connections:write"],
            connectionIds: "*",
            expiresIn: 300,
          });
          await assert.rejects(
            createClient({
              baseUrl,
              token: connectorOnly.token,
            }).updateConnection(connection.id, rotation),
            denied("INSUFFICIENT_SCOPE"),
          );
          await assert.rejects(
            admin.updateConnection(connection.id, {
              connectionString: rotation.connectionString,
            }),
            denied("SQL_PARAMETER_REQUIRED"),
          );
          await assert.rejects(
            admin.updateConnection(connection.id, {
              ...rotation,
              sqlValidation: { unrelated: definition.validation! },
            }),
            denied("INVALID_SQL_VALIDATION"),
          );
          const incompatibleSource = join(dir, `incompatible.${engine}`);
          if (engine === "sqlite") {
            const db = new Database(incompatibleSource);
            db.exec("CREATE TABLE unrelated(id INTEGER)");
            db.close();
          } else {
            const db = await DuckDBInstance.create(incompatibleSource);
            const c = await db.connect();
            await c.run("CREATE TABLE unrelated(id INTEGER)");
            c.closeSync();
            db.closeSync();
          }
          await assert.rejects(
            admin.updateConnection(connection.id, {
              ...rotation,
              connectionString: fileSourceUri(engine, incompatibleSource),
            }),
            denied("DATABASE_ERROR"),
          );
          assert.deepEqual(
            (await viewer(fresh.token).queryChart(dash.id, "orders")).rows.map(
              (r) => Number(r.amount),
            ),
            [10, 20],
            "failed connection validation preserves the source and existing sessions",
          );
          await admin.updateConnection(connection.id, rotation);
          await assert.rejects(
            viewer(fresh.token).queryChart(dash.id, "orders"),
            denied("FORBIDDEN"),
          );
          const rotated = await mint(tenantA);
          assert.deepEqual(
            (
              await viewer(rotated.token).queryChart(dash.id, "orders")
            ).rows.map((r) => Number(r.amount)),
            [10, 20],
          );
          await admin.revokeEmbeds(dash.id);
          await assert.rejects(
            viewer(rotated.token).queryChart(dash.id, "orders"),
            denied("FORBIDDEN"),
          );
          await stop();
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.equal(snapshot.schemaVersion, 26);
          assert.ok(!JSON.stringify(snapshot).includes(tenantA));
          assert.ok(!JSON.stringify(snapshot).includes(tenantB));
          const hostileSnapshot = structuredClone(snapshot);
          Object.assign(hostileSnapshot.dashboards[0].charts[0].query, {
            identity: { tenant: tenantB },
          });
          assert.throws(
            () => parseMetadata(hostileSnapshot),
            /Invalid or unsupported metadata/,
          );
          assert.throws(
            () => parseMetadata({ ...snapshot, schemaVersion: 4 }),
            /Invalid or unsupported metadata/,
          );
          server = await createServer(config);
          baseUrl = await start();
          admin = createClient({ baseUrl, token: config.adminToken });
          const restarted = await mint(tenantA);
          assert.deepEqual(
            (
              await viewer(restarted.token).queryChart(dash.id, "orders")
            ).rows.map((r) => Number(r.amount)),
            [10, 20],
          );
          await admin.deleteDashboard(dash.id);
          await admin.deleteDataset(saved.id);
          assert.equal(
            (await admin.getAssetRevision("dataset", saved.id)).deleted,
            true,
          );
        } finally {
          if (server.listening) await stop();
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
  }
