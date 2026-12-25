import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer } from "../apps/server/src/index.js";
import {
  createClient,
  ApiError,
  type SemanticViewInput,
} from "@flash_board/client";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
const run = promisify(execFile);
const denied = (code: string) => (error: unknown) =>
  error instanceof ApiError && error.code === code;

for (const engine of ["sqlite", "duckdb"] as const)
  for (const backend of ["json", "sqlite"] as const) {
    test(
      `${engine}/${backend}: named metrics, correct ratio totals, tenant isolation, versions, dependencies, CLI and restart`,
      { skip: !process.env.SQL_PYTHON },
      async () => {
        const dir = await mkdtemp(join(tmpdir(), "fb-semantic-"));
        const source = join(dir, `data.${engine}`);
        const fixture =
          "CREATE TABLE orders(id INTEGER, tenant TEXT, country TEXT, amount INTEGER, status TEXT); INSERT INTO orders VALUES(1,'alpha','US',10,'paid'),(2,'alpha','US',20,'paid'),(3,'alpha','CN',90,'paid'),(4,'alpha','CN',999,'refunded'),(1,'beta','US',900,'paid')";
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
          metadataBackend: backend,
          port: 0,
          sqlPython: process.env.SQL_PYTHON,
          adminToken: "semantic-private-administrator-token-32",
          tokenSecret: "semantic-private-signing-secret-32",
          connectionKey: Buffer.alloc(32, 9).toString("base64"),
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
        let client = createClient({ baseUrl, token: config.adminToken });
        const viewer = (token: string) =>
          createClient({
            baseUrl,
            token,
            fetch: (url, opts) =>
              fetch(url, {
                ...opts,
                headers: {
                  ...opts?.headers,
                  Origin: "https://renderer.example",
                },
              }),
          });
        try {
          const connection = await client.createConnection({
            name: engine,
            connectionString: `${engine}://${source}`,
          });
          const definition = {
            name: "Orders",
            connectionId: connection.id,
            columns: ["id", "tenant", "country", "amount", "status"],
            sql: {
              text: "SELECT * FROM orders WHERE tenant=:tenant",
              parameters: [
                {
                  name: "tenant",
                  type: "string" as const,
                  source: "identity" as const,
                },
              ],
            },
            validation: { identity: { tenant: "alpha" } },
          };
          const dataset = await client.createDataset(definition);
          const input: SemanticViewInput = {
            ...JSON.parse(
              await readFile(
                new URL("../examples/semantic-revenue.json", import.meta.url),
                "utf8",
              ),
            ),
            datasetId: dataset.id,
          };
          const view = await client.createSemanticView(input);
          assert.equal(
            (await client.getAssetRevision("semanticView", view.id)).version,
            1,
          );
          assert.equal(
            (await client.listSemanticViews("average order")).length,
            1,
          );
          const query = {
            datasetId: dataset.id,
            semantic: { viewId: view.id, metrics: ["aov"] },
          };
          const authorQuery = { ...query, identity: { tenant: "alpha" } };
          const total = await client.query(authorQuery);
          assert.deepEqual(total.columns, ["aov"]);
          assert.deepEqual(Object.keys(total.rows[0]), ["aov"]);
          assert.equal(Number(total.rows[0].aov), 40);
          assert.deepEqual(total.formats, {
            aov: { style: "currency", currency: "USD", precision: 2 },
          });
          assert.equal(Object.hasOwn(total.formats!, "revenue"), false);
          const grouped = await client.query({
            ...authorQuery,
            dimensions: ["country"],
            orderBy: [{ field: "country", direction: "asc" }],
          });
          assert.deepEqual(
            grouped.rows.map((r) => [r.country, Number(r.aov)]),
            [
              ["CN", 90],
              ["US", 15],
            ],
          );
          const composed = await client.createSemanticView({
            ...input,
            name: "Calculated profit",
            metrics: [
              ...input.metrics,
              {
                id: "margin",
                label: "Margin",
                kind: "ratio",
                numerator: "profit",
                denominator: "revenue",
              },
              {
                id: "profit",
                label: "Profit",
                kind: "calculation",
                op: "subtract",
                left: { metric: "revenue" },
                right: { metric: "cost" },
              },
              {
                id: "cost",
                label: "Cost",
                kind: "calculation",
                op: "multiply",
                left: { metric: "revenue" },
                right: { value: 0.25 },
              },
              {
                id: "unit_profit",
                label: "Profit per order",
                kind: "ratio",
                numerator: "profit",
                denominator: "orders",
              },
              {
                id: "margin_per_order",
                label: "Nested ratio",
                kind: "ratio",
                numerator: "margin",
                denominator: "orders",
              },
              {
                id: "zero",
                label: "Zero denominator",
                kind: "calculation",
                op: "divide",
                left: { metric: "profit" },
                right: { value: 0 },
              },
              {
                id: "adjusted",
                label: "Adjusted profit",
                kind: "calculation",
                op: "add",
                left: { metric: "profit" },
                right: { value: -5 },
              },
            ],
          });
          const calculatedQuery = {
            ...authorQuery,
            semantic: {
              viewId: composed.id,
              metrics: [
                "profit",
                "margin",
                "unit_profit",
                "margin_per_order",
                "zero",
                "adjusted",
              ],
            },
          };
          const calculated = (await client.query(calculatedQuery)).rows[0];
          assert.deepEqual(
            Object.keys(calculated).sort(),
            [...calculatedQuery.semantic.metrics].sort(),
          );
          assert.equal(Number(calculated.profit), 90);
          assert.equal(Number(calculated.margin), 0.75);
          assert.equal(Number(calculated.unit_profit), 30);
          assert.equal(Number(calculated.margin_per_order), 0.25);
          assert.equal(Number(calculated.adjusted), 85);
          assert.equal(calculated.zero, null);
          assert.equal(
            (
              await client.query({
                ...calculatedQuery,
                filters: [{ field: "country", op: "eq", value: "missing" }],
              })
            ).rows[0].profit,
            null,
          );
          const sorted = await client.query({
            ...calculatedQuery,
            dimensions: ["country"],
            aggregateFilters: [{ field: "profit", op: "gt", value: 25 }],
            orderBy: [{ field: "profit", direction: "desc" }],
            limit: 1,
          });
          assert.deepEqual(
            sorted.rows.map((r) => [r.country, Number(r.profit)]),
            [["CN", 67.5]],
          );
          await assert.rejects(
            client.createSemanticView({
              ...input,
              metrics: [
                {
                  id: "a",
                  label: "A",
                  kind: "ratio",
                  numerator: "b",
                  denominator: "b",
                },
                {
                  id: "b",
                  label: "B",
                  kind: "calculation",
                  op: "add",
                  left: { metric: "a" },
                  right: { value: 1 },
                },
              ],
            }),
            denied("SEMANTIC_METRIC_CYCLE"),
          );
          assert.equal(
            (
              await client.query({
                ...authorQuery,
                filters: [{ field: "country", op: "eq", value: "missing" }],
              })
            ).rows[0].aov,
            null,
          );
          await assert.rejects(
            client.query({
              ...authorQuery,
              filters: [{ field: "tenant", op: "eq", value: "beta" }],
            }),
            denied("SEMANTIC_FILTER_FORBIDDEN"),
          );
          await assert.rejects(
            client.query({
              ...authorQuery,
              semantic: { viewId: view.id, metrics: ["missing"] },
            }),
            denied("SEMANTIC_METRIC_MISSING"),
          );
          await assert.rejects(
            client.createSemanticView({
              ...input,
              metrics: [
                {
                  id: "a",
                  kind: "ratio",
                  label: "A",
                  numerator: "b",
                  denominator: "b",
                },
                {
                  id: "b",
                  kind: "ratio",
                  label: "B",
                  numerator: "a",
                  denominator: "a",
                },
              ],
            }),
            denied("SEMANTIC_METRIC_CYCLE"),
          );
          const dashboard = await client.createDashboard({
            title: "Business metrics",
            filters: [{ field: "country", label: "Country", type: "text" }],
            charts: [
              { id: "aov", title: "AOV", type: "metric", y: "aov", query },
              {
                id: "countries",
                title: "By country",
                type: "bar",
                x: "country",
                y: "aov",
                query: { ...query, dimensions: ["country"] },
              },
            ],
          });
          const mint = (tenant: string) =>
            client.createEmbed(dashboard.id, {
              allowedOrigins: ["https://renderer.example"],
              identity: { [dataset.id]: { tenant } },
            });
          const alpha = await mint("alpha"),
            beta = await mint("beta");
          assert.deepEqual(
            (await viewer(alpha.token).queryChart(dashboard.id, "aov")).formats,
            total.formats,
          );
          assert.equal(
            Number(
              (await viewer(alpha.token).queryChart(dashboard.id, "aov"))
                .rows[0].aov,
            ),
            40,
          );
          assert.equal(
            Number(
              (await viewer(beta.token).queryChart(dashboard.id, "aov")).rows[0]
                .aov,
            ),
            900,
          );
          const csv = await viewer(alpha.token).exportChart(
            dashboard.id,
            "aov",
            [{ field: "country", op: "eq", value: "US" }],
          );
          assert.match(csv.content, /15/);
          assert.ok(!csv.content.includes("revenue"));
          assert.ok(!csv.content.includes("$") && !csv.content.includes("USD"));
          await assert.rejects(
            viewer(alpha.token).getSemanticView(view.id),
            denied("FORBIDDEN"),
          );
          assert.equal(
            (await client.semanticViewUsage(view.id)).usages.length,
            2,
          );
          await assert.rejects(
            client.deleteSemanticView(view.id),
            denied("RESOURCE_IN_USE"),
          );
          await assert.rejects(
            client.deleteDataset(dataset.id),
            denied("RESOURCE_IN_USE"),
          );
          await assert.rejects(
            client.updateSemanticView(
              view.id,
              {
                ...input,
                metrics: input.metrics.filter((m) => m.id !== "aov"),
              },
              {
                expectedVersion: (
                  await client.getAssetRevision("semanticView", view.id)
                ).version,
              },
            ),
            denied("SEMANTIC_VIEW_IN_USE"),
          );
          await assert.rejects(
            client.updateDataset(
              dataset.id,
              {
                ...definition,
                columns: definition.columns.filter((c) => c !== "amount"),
              },
              {
                expectedVersion: (
                  await client.getAssetRevision("dataset", dataset.id)
                ).version,
              },
            ),
            denied("SEMANTIC_FIELD_MISSING"),
          );
          await client.updateSemanticView(
            view.id,
            {
              ...input,
              metrics: input.metrics.map((m) =>
                m.kind === "ratio" ? { ...m, scale: 100 } : m,
              ),
            },
            { expectedVersion: 1 },
          );
          await assert.rejects(
            client.updateSemanticView(view.id, input, { expectedVersion: 1 }),
            denied("REVISION_CONFLICT"),
          );
          await assert.rejects(
            viewer(alpha.token).queryChart(dashboard.id, "aov"),
            denied("FORBIDDEN"),
          );
          assert.equal(
            Number(
              (
                await viewer((await mint("alpha")).token).queryChart(
                  dashboard.id,
                  "aov",
                )
              ).rows[0].aov,
            ),
            4000,
          );
          const other = await client.createConnection({
            name: "Other",
            connectionString: `${engine}://${source}`,
          });
          const credential = await client.createServiceCredential({
            name: "Other source reader",
            scopes: ["datasets:read"],
            connectionIds: [other.id],
            expiresIn: 300,
          });
          const scoped = createClient({ baseUrl, token: credential.token });
          assert.deepEqual(await scoped.listSemanticViews(), []);
          await assert.rejects(
            scoped.getSemanticView(view.id),
            denied("RESOURCE_FORBIDDEN"),
          );
          const cli = join(process.cwd(), "packages/cli/dist/index.js");
          const output = await run(
            process.execPath,
            [cli, "views", "usage", view.id],
            {
              env: {
                ...process.env,
                FLASHBOARD_URL: baseUrl,
                FLASHBOARD_TOKEN: config.adminToken,
                FLASHBOARD_ORIGIN: "",
              },
            },
          );
          assert.equal(JSON.parse(output.stdout).usages.length, 2);
          const audit = await client.listAudit();
          assert.ok(
            audit.events.some((e) => e.action === "semanticView.update"),
          );
          await stop();
          const snapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete snapshot.assetHistory;
          assert.equal(snapshot.schemaVersion, 26);
          assert.throws(
            () => parseMetadata({ ...snapshot, schemaVersion: 6 }),
            /Invalid or unsupported/,
          );
          assert.throws(
            () => parseMetadata({ ...snapshot, schemaVersion: 5 }),
            /Invalid or unsupported/,
          );
          server = await createServer(config);
          baseUrl = await start();
          client = createClient({ baseUrl, token: config.adminToken });
          assert.equal(
            Number((await client.query(calculatedQuery)).rows[0].profit),
            90,
          );
          assert.equal(
            Number((await client.query(authorQuery)).rows[0].aov),
            4000,
          );
          await client.deleteDashboard(dashboard.id);
          await client.deleteSemanticView(view.id);
          assert.equal(
            (await client.getAssetRevision("semanticView", view.id)).deleted,
            true,
          );
          // Preaggregated distinct counts cannot be summed across undeclared dimensions.
          await assert.rejects(
            client.createSemanticView({
              ...input,
              grain: { kind: "aggregate", keys: ["country"] },
              metrics: [
                {
                  id: "users",
                  label: "Users",
                  kind: "aggregate",
                  op: "count_distinct",
                  field: "id",
                },
              ],
            }),
            denied("SEMANTIC_ROLLUP_UNSAFE"),
          );
          const aggregate = await client.createSemanticView({
            ...input,
            grain: { kind: "aggregate", keys: ["country"] },
            metrics: [
              {
                id: "amount",
                label: "Amount",
                kind: "aggregate",
                op: "sum",
                field: "amount",
              },
            ],
          });
          await assert.rejects(
            client.query({
              ...authorQuery,
              semantic: { viewId: aggregate.id, metrics: ["amount"] },
            }),
            denied("SEMANTIC_ROLLUP_UNSAFE"),
          );
          // Relationships document compatible joins; declaring one never executes it.
          const relationalInput: SemanticViewInput = {
            ...input,
            dimensions: [
              ...input.dimensions,
              {
                field: "id",
                label: "Order ID",
                type: "number",
                filterable: false,
              },
            ],
          };
          const target = await client.createSemanticView({
            ...relationalInput,
            name: "Order identities",
          });
          const relationship = {
            id: "order_identity",
            targetViewId: target.id,
            cardinality: "many_to_one" as const,
            on: [
              { source: "tenant", target: "tenant" },
              { source: "id", target: "id" },
            ],
          };
          const relatedInput = {
            ...relationalInput,
            relationships: [relationship],
          };
          const related = await client.createSemanticView(relatedInput);
          assert.deepEqual(
            (await client.semanticViewUsage(target.id)).relationships,
            [{ viewId: related.id, relationshipId: relationship.id }],
          );
          assert.equal(
            Number(
              (
                await client.query({
                  ...authorQuery,
                  semantic: { viewId: related.id, metrics: ["aov"] },
                })
              ).rows[0].aov,
            ),
            40,
          );
          await assert.rejects(
            client.deleteSemanticView(target.id),
            denied("RESOURCE_IN_USE"),
          );
          await assert.rejects(
            client.createSemanticView({
              ...relatedInput,
              relationships: [
                { ...relationship, targetViewId: "missing-view" },
              ],
            }),
            denied("SEMANTIC_RELATIONSHIP_MISSING"),
          );
          await assert.rejects(
            client.createSemanticView({
              ...relatedInput,
              relationships: [relationship, relationship],
            }),
            denied("SEMANTIC_RELATIONSHIP_DUPLICATE"),
          );
          // Dropping tenant from a composite identity cannot claim a many-to-one relation.
          await assert.rejects(
            client.createSemanticView({
              ...relatedInput,
              relationships: [
                { ...relationship, on: [{ source: "id", target: "id" }] },
              ],
            }),
            denied("SEMANTIC_RELATIONSHIP_GRAIN"),
          );
          await assert.rejects(
            client.updateSemanticView(
              target.id,
              {
                ...relationalInput,
                dimensions: relationalInput.dimensions.map((d) =>
                  d.field === "id" ? { ...d, type: "string" } : d,
                ),
              },
              {
                expectedVersion: (
                  await client.getAssetRevision("semanticView", target.id)
                ).version,
              },
            ),
            denied("SEMANTIC_RELATIONSHIP_TYPE"),
          );
          await assert.rejects(
            client.updateSemanticView(
              target.id,
              {
                ...relationalInput,
                dimensions: relationalInput.dimensions.filter(
                  (d) => d.field !== "id",
                ),
              },
              {
                expectedVersion: (
                  await client.getAssetRevision("semanticView", target.id)
                ).version,
              },
            ),
            denied("SEMANTIC_RELATIONSHIP_FIELD"),
          );
          await assert.rejects(
            client.updateSemanticView(
              target.id,
              {
                ...relationalInput,
                grain: { kind: "rows", keys: ["tenant", "id", "country"] },
              },
              {
                expectedVersion: (
                  await client.getAssetRevision("semanticView", target.id)
                ).version,
              },
            ),
            denied("SEMANTIC_RELATIONSHIP_GRAIN"),
          );
          assert.equal(
            (await client.getAssetRevision("semanticView", target.id)).version,
            1,
          );
          const foreignDataset = await client.createDataset({
            ...definition,
            connectionId: other.id,
          });
          const foreignView = await client.createSemanticView({
            ...relationalInput,
            datasetId: foreignDataset.id,
          });
          await assert.rejects(
            client.createSemanticView({
              ...relatedInput,
              relationships: [
                { ...relationship, targetViewId: foreignView.id },
              ],
            }),
            denied("SEMANTIC_RELATIONSHIP_SOURCE"),
          );
          const writer = await client.createServiceCredential({
            name: "Scoped modeler",
            scopes: ["datasets:write"],
            connectionIds: [connection.id],
            expiresIn: 300,
          });
          await assert.rejects(
            createClient({ baseUrl, token: writer.token }).createSemanticView({
              ...relatedInput,
              relationships: [
                { ...relationship, targetViewId: foreignView.id },
              ],
            }),
            denied("RESOURCE_FORBIDDEN"),
          );
          // A valid registry cannot be silently moved to a different connection.
          const sourceDataset = await client.createDataset(definition);
          const sourceView = await client.createSemanticView({
            ...relatedInput,
            datasetId: sourceDataset.id,
          });
          await assert.rejects(
            client.updateDataset(
              sourceDataset.id,
              {
                ...definition,
                connectionId: other.id,
              },
              {
                expectedVersion: (
                  await client.getAssetRevision("dataset", sourceDataset.id)
                ).version,
              },
            ),
            denied("SEMANTIC_RELATIONSHIP_SOURCE"),
          );
          assert.equal(
            (await client.getAssetRevision("dataset", sourceDataset.id))
              .version,
            1,
          );
          await stop();
          const graphSnapshot = await readMetadataSnapshot(config.dataDir);
          // Test this feature’s legacy envelope/graph independently of v24 history.
          delete graphSnapshot.assetHistory;
          assert.throws(
            () =>
              parseMetadata({
                ...graphSnapshot,
                semanticViews: graphSnapshot.semanticViews?.map((v) =>
                  v.id === related.id
                    ? {
                        ...v,
                        relationships: [
                          { ...relationship, targetViewId: "missing-view" },
                        ],
                      }
                    : v,
                ),
              }),
            /Invalid or unsupported/,
          );
          server = await createServer(config);
          baseUrl = await start();
          client = createClient({ baseUrl, token: config.adminToken });
          assert.equal(
            (await client.semanticViewUsage(target.id)).relationships.length,
            2,
          );
          await client.deleteSemanticView(sourceView.id);
          await client.updateSemanticView(related.id, relationalInput, {
            expectedVersion: 1,
          });
          assert.deepEqual(
            (await client.semanticViewUsage(target.id)).relationships,
            [],
          );
          await client.deleteSemanticView(target.id);
        } finally {
          if (server.listening) await stop();
          await rm(dir, { recursive: true, force: true });
        }
      },
    );
  }
