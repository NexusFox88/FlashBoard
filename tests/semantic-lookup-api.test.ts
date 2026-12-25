import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createClient, ApiError } from "@flash_board/client";
import {
  type DashboardInput,
  type Query,
  type Dataset,
} from "@flash_board/schema";
import { createServer } from "../apps/server/src/index.js";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import { type BoundStatement } from "../apps/server/src/data/sql-authoring.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { definitions } from "./helpers/semantic-lookups.js";

const denied =
  (...codes: string[]) =>
  (e: unknown) =>
    e instanceof ApiError && codes.includes(e.code);
const withoutId = <T extends { id: string }>(record: T): Omit<T, "id"> => {
  const { id: _, ...input } = record;
  return input;
};
const tableInput = (d: Dataset) => ({
  name: d.name,
  connectionId: d.connectionId,
  schema: d.schema!,
  table: d.table!,
  columns: d.columns,
  ...(d.joins ? { joins: d.joins } : {}),
});
class ObservedSQLite extends SQLiteExecutor {
  after?: () => Promise<void>;
  async executeStatement(credential: string, statement: BoundStatement) {
    const result = await super.executeStatement(credential, statement);
    const after = this.after;
    this.after = undefined;
    await after?.();
    return result;
  }
}

for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  test(
    `${engine}: semantic lookups survive scoped query, controls, drill, CSV, metadata restart and dependency changes`,
    { skip: engine === "postgres" && !process.env.TEST_DATABASE_URL },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-lookup-api-"));
      const sourceFile = join(dir, `source.${engine}`);
      const fixtureFile = await readFile(
        new URL("fixture.sql", import.meta.url),
        "utf8",
      );
      const fixture = fixtureFile
        .split(
          "-- BEGIN SEMANTIC LOOKUP FIXTURE (also executed by SQLite and DuckDB tests)\n",
        )[1]
        .split("-- END SEMANTIC LOOKUP FIXTURE")[0];
      if (engine === "sqlite") {
        const db = new Database(sourceFile);
        db.exec(fixture);
        db.close();
      }
      if (engine === "duckdb") {
        const db = await DuckDBInstance.create(sourceFile);
        const c = await db.connect();
        await c.run(fixture);
        c.closeSync();
        db.closeSync();
      }
      const executor = engine === "sqlite" ? new ObservedSQLite() : undefined;
      const config = {
        port: 0,
        dataDir: join(dir, "state"),
        adminToken: "lookup-api-private-admin-token-32",
        tokenSecret: "lookup-api-private-signature-key-32",
        connectionKey: Buffer.alloc(32, 8).toString("base64"),
      };
      let server = await createServer(config, executor ? { executor } : {});
      const listen = async () => {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      };
      let baseUrl = await listen();
      let admin = createClient({ baseUrl, token: config.adminToken });
      const viewer = (token: string) =>
        createClient({
          baseUrl,
          token,
          fetch: (url, options) =>
            fetch(url, {
              ...options,
              headers: { ...options?.headers, Origin: "https://lookup.host" },
            }),
        });
      try {
        const conn = await admin.createConnection({
          name: "Lookup warehouse",
          connectionString:
            engine === "postgres"
              ? process.env.TEST_DATABASE_URL!
              : `${engine}://${sourceFile}`,
        });
        const defs = definitions(engine === "postgres" ? "public" : "main");
        const root = await admin.createDataset({
          ...tableInput(defs.source),
          connectionId: conn.id,
        });
        const target = await admin.createDataset({
          ...tableInput(defs.target),
          connectionId: conn.id,
        });
        let customer = await admin.createSemanticView({
          ...withoutId(defs.customer),
          datasetId: target.id,
        });
        const orders = await admin.createSemanticView({
          ...withoutId(defs.orders),
          datasetId: root.id,
          relationships: defs.orders.relationships!.map((r) => ({
            ...r,
            targetViewId: customer.id,
          })),
        });
        const query: Query = {
          datasetId: root.id,
          semantic: {
            viewId: orders.id,
            metrics: ["aov"],
            relatedDimensions: [
              { relationshipId: "customer", field: "industry", as: "sector" },
            ],
          },
          dimensions: ["sector"],
          orderBy: [{ field: "sector", direction: "asc", nulls: "last" }],
        };
        assert.equal((await admin.validateQuery(query)).valid, true);
        const input: DashboardInput = {
          title: "Revenue by industry",
          filters: [{ field: "sector", label: "Industry", type: "text" }],
          charts: [
            {
              id: "revenue",
              title: "Order value",
              type: "bar",
              x: "sector",
              y: "aov",
              showExplanation: true,
              query,
              drilldown: {
                dimensions: ["id"],
                details: {
                  columns: ["id", "sector", "amount"],
                  orderBy: [{ field: "id", direction: "asc" }],
                  limit: 1,
                },
              },
            },
          ],
        };
        assert.equal((await admin.validateDashboard(input)).valid, true);
        const dash = await admin.createDashboard(input);
        const policy = {
          allowedOrigins: ["https://lookup.host"],
          rowFilters: [{ field: "tenant", op: "eq" as const, value: "alpha" }],
        };
        let session = await admin.createEmbed(dash.id, policy);
        let client = viewer(session.token);
        const result = await client.queryChart(dash.id, "revenue", [], {
          explain: true,
        });
        assert.deepEqual(
          result.rows.map((r) => [r.sector, Number(r.aov)]),
          [
            ["Retail", 40],
            ["Software", 15],
            [null, 6],
          ],
        );
        assert.equal(result.explanation?.source.kind, "joined");
        assert.deepEqual(result.explanation?.source.related?.[0], {
          relationshipId: "customer",
          dataset: { id: target.id, name: target.name, version: 1 },
          semanticView: { id: customer.id, name: customer.name, version: 1 },
          columns: [{ field: "industry", as: "sector" }],
        });
        assert.doesNotMatch(
          JSON.stringify(result),
          /private alpha|private beta|99999|lookup_customers|flashboard_guard/,
        );
        const selected = [
          { field: "sector", op: "eq" as const, value: "Software" },
        ];
        assert.equal(
          Number(
            (await client.queryChart(dash.id, "revenue", selected)).rows[0].aov,
          ),
          15,
        );
        const details = await client.queryChart(dash.id, "revenue", [], {
          drill: { values: ["Software"], details: true },
        });
        assert.equal(details.rows.length, 1);
        assert.equal(Number(details.rows[0].amount), 10);
        assert.equal(details.rows[0].sector, "Software");
        const next = await client.queryChart(dash.id, "revenue", [], {
          drill: { values: ["Software"], details: true },
          page: 1,
        });
        assert.equal(Number(next.rows[0].amount), 20);
        const csv = await client.exportChart(dash.id, "revenue", selected);
        assert.match(csv.content, /Software/);
        assert.doesNotMatch(csv.content, /Retail|99999|flashboard_guard/);
        assert.equal(
          (await admin.semanticViewUsage(customer.id)).usages[0].chartId,
          "revenue",
        );
        assert.ok(
          (await admin.checkDataset(target.id)).dependentDashboards.some(
            (d) => d.id === dash.id,
          ),
        );
        await assert.rejects(
          admin.updateSemanticView(
            customer.id,
            {
              ...withoutId(customer),
              dimensions: customer.dimensions.filter(
                (d) => d.field !== "industry",
              ),
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("semanticView", customer.id)
              ).version,
            },
          ),
          denied("SEMANTIC_VIEW_IN_USE"),
        );
        await assert.rejects(
          admin.updateSemanticView(
            customer.id,
            {
              ...withoutId(customer),
              where: { field: "industry", op: "eq", value: "Retail" },
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("semanticView", customer.id)
              ).version,
            },
          ),
          denied("SEMANTIC_VIEW_IN_USE"),
        );
        await assert.rejects(
          admin.updateSemanticView(
            orders.id,
            {
              ...withoutId(orders),
              relationships: [],
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("semanticView", orders.id)
              ).version,
            },
          ),
          denied("SEMANTIC_VIEW_IN_USE"),
        );
        await assert.rejects(
          admin.updateDataset(
            target.id,
            {
              ...tableInput(target),
              joins: [
                {
                  type: "left" as const,
                  schema: defs.target.schema!,
                  table: defs.target.table!,
                  on: [{ base: "id", joined: "id" }],
                  columns: [{ field: "id", as: "extra" }],
                },
              ],
              columns: [...target.columns, "extra"],
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("dataset", target.id)
              ).version,
            },
          ),
          denied("DATASET_IN_USE"),
        );
        await assert.rejects(
          admin.deleteSemanticView(customer.id),
          denied("RESOURCE_IN_USE"),
        );
        await assert.rejects(
          admin.deleteDataset(target.id),
          denied("RESOURCE_IN_USE"),
        );
        // Compatible target changes revoke sessions and advance explanation provenance.
        customer = await admin.updateSemanticView(
          customer.id,
          {
            ...withoutId(customer),
            name: "Updated customer segments",
          },
          {
            expectedVersion: (
              await admin.getAssetRevision("semanticView", customer.id)
            ).version,
          },
        );
        await assert.rejects(
          client.queryChart(dash.id, "revenue"),
          denied("FORBIDDEN"),
        );
        session = await admin.createEmbed(dash.id, policy);
        client = viewer(session.token);
        assert.equal(
          (await client.queryChart(dash.id, "revenue", [], { explain: true }))
            .explanation?.source.related?.[0].semanticView.version,
          2,
        );
        await admin.updateDataset(
          target.id,
          {
            ...tableInput(target),
            table: "lookup_duplicate_customers",
          },
          {
            expectedVersion: (
              await admin.getAssetRevision("dataset", target.id)
            ).version,
          },
        );
        await assert.rejects(
          client.queryChart(dash.id, "revenue"),
          denied("FORBIDDEN"),
        );
        client = viewer((await admin.createEmbed(dash.id, policy)).token);
        await assert.rejects(
          client.queryChart(dash.id, "revenue"),
          denied("SEMANTIC_GRAIN_VIOLATION"),
        );
        await assert.rejects(
          client.exportChart(dash.id, "revenue"),
          denied("SEMANTIC_GRAIN_VIOLATION"),
        );
        await admin.updateDataset(target.id, tableInput(target), {
          expectedVersion: (await admin.getAssetRevision("dataset", target.id))
            .version,
        });
        client = viewer((await admin.createEmbed(dash.id, policy)).token);
        assert.equal(
          (await client.queryChart(dash.id, "revenue")).rows.length,
          3,
        );
        const credential = await admin.createServiceCredential({
          name: "Scoped analyst",
          scopes: ["datasets:read", "queries:execute", "dashboards:read"],
          connectionIds: [conn.id],
          expiresIn: 600,
        });
        const agent = createClient({ baseUrl, token: credential.token });
        assert.equal(
          (
            await agent.query({
              ...query,
              filters: [{ field: "tenant", op: "eq", value: "alpha" }],
            })
          ).rows.length,
          3,
        );
        await assert.rejects(
          viewer(session.token).query(query),
          denied("FORBIDDEN"),
        );
        if (executor) {
          executor.after = async () => {
            customer = await admin.updateSemanticView(
              customer.id,
              {
                ...withoutId(customer),
                name: "Concurrent target revision",
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("semanticView", customer.id)
                ).version,
              },
            );
          };
          await assert.rejects(
            agent.query(query),
            denied("SEMANTIC_VIEW_CHANGED"),
          );
          executor.after = async () => {
            await admin.updateDataset(
              target.id,
              {
                ...tableInput(target),
                name: "Concurrent source revision",
              },
              {
                expectedVersion: (
                  await admin.getAssetRevision("dataset", target.id)
                ).version,
              },
            );
          };
          await assert.rejects(agent.query(query), denied("DATASET_CHANGED"));
          executor.after = async () => {
            await admin.revokeServiceCredential(credential.credential.id);
          };
          await assert.rejects(agent.query(query), denied("UNAUTHORIZED"));
        }
        const state = await readMetadataSnapshot(config.dataDir);
        // Test this feature’s legacy envelope/graph independently of v24 history.
        delete state.assetHistory;
        assert.equal(state.schemaVersion, 26);
        assert.throws(() => parseMetadata({ ...state, schemaVersion: 22 }));
        const invalid = structuredClone(state);
        invalid.semanticViews!.find((v) => v.id === customer.id)!.dimensions =
          customer.dimensions.filter((d) => d.field !== "industry");
        assert.throws(() => parseMetadata(invalid));
        server.close();
        await once(server, "close");
        server = await createServer(config, executor ? { executor } : {});
        baseUrl = await listen();
        admin = createClient({ baseUrl, token: config.adminToken });
        client = viewer((await admin.createEmbed(dash.id, policy)).token);
        assert.deepEqual(
          (await client.queryChart(dash.id, "revenue")).rows.map((r) =>
            Number(r.aov),
          ),
          [40, 15, 6],
        );
        if (executor) {
          server.close();
          await once(server, "close");
          let unchecked = 0;
          server = await createServer(config, {
            executor: {
              sqlDialect: "sqlite",
              validateConnection: executor.validateConnection.bind(executor),
              validateQuery: executor.validateQuery.bind(executor),
              test: executor.test.bind(executor),
              catalog: executor.catalog.bind(executor),
              execute: async (...args) => {
                unchecked++;
                return executor.execute(...args);
              },
            },
          });
          baseUrl = await listen();
          admin = createClient({ baseUrl, token: config.adminToken });
          await assert.rejects(
            admin.validateQuery(query),
            denied("SEMANTIC_GUARD_UNSUPPORTED"),
          );
          await assert.rejects(
            admin.query(query),
            denied("SEMANTIC_GUARD_UNSUPPORTED"),
          );
          assert.equal(unchecked, 0);
        }
      } finally {
        server.close();
        await once(server, "close");
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
