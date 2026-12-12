import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createClient, ApiError, queryResultToCsv } from "@flash_board/client";
import {
  dashboardInputSchema,
  mapDashboardFilters,
  dashboardClickFilter,
  type DashboardInput,
} from "@flash_board/schema";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";

const definition: DashboardInput = {
  title: "Markets",
  filters: [
    {
      field: "market",
      label: "Market",
      type: "text",
      targets: [
        { chartId: "a", field: "country" },
        { chartId: "b", field: "region" },
      ],
    },
  ],
  charts: ["a", "b", "c"].map((id) => ({
    id,
    title: id,
    type: "table",
    query: { datasetId: id, dimensions: [id === "b" ? "region" : "country"] },
  })),
};
test("dimension bindings reject ambiguous definitions and never interpret source names as logical controls", () => {
  const d = dashboardInputSchema.parse(definition);
  const selection = [{ field: "market", op: "eq" as const, value: "US" }];
  assert.deepEqual(mapDashboardFilters(d, "a", selection), [
    { ...selection[0], field: "country" },
  ]);
  assert.deepEqual(mapDashboardFilters(d, "b", selection), [
    { ...selection[0], field: "region" },
  ]);
  assert.deepEqual(mapDashboardFilters(d, "c", selection), []);
  assert.deepEqual(selection[0].field, "market");
  assert.throws(() =>
    mapDashboardFilters(d, "c", [{ field: "country", op: "eq", value: "US" }]),
  );
  assert.equal(dashboardClickFilter(d, "a", "country")?.field, "market");
  assert.equal(dashboardClickFilter(d, "c", "country"), undefined);
  for (const targets of [
    [],
    [{ chartId: "unknown", field: "country" }],
    [
      { chartId: "a", field: "country" },
      { chartId: "a", field: "region" },
    ],
  ])
    assert.equal(
      dashboardInputSchema.safeParse({
        ...d,
        filters: [{ ...d.filters![0], targets }],
      }).success,
      false,
    );
  assert.equal(
    dashboardInputSchema.safeParse({
      ...d,
      filters: [d.filters![0], { ...d.filters![0], field: "other" }],
    }).success,
    false,
  );
  assert.equal(
    dashboardInputSchema.safeParse({
      ...d,
      filters: [d.filters![0], d.filters![0]],
    }).success,
    false,
  );
  const legacy = {
    ...d,
    filters: [
      {
        field: "country",
        label: "Country",
        type: "text" as const,
        op: "contains" as const,
      },
    ],
  };
  assert.equal(
    mapDashboardFilters(legacy, "c", [
      { field: "country", op: "contains", value: "U" },
    ])[0].field,
    "country",
  );
  assert.equal(dashboardClickFilter(legacy, "a", "country")?.field, "country");
  const metricAlias = structuredClone(d);
  metricAlias.charts[0].query = {
    datasetId: "a",
    metrics: [{ op: "count", as: "country" }],
  };
  assert.equal(dashboardClickFilter(metricAlias, "a", "country"), undefined);
});

for (const engine of ["sqlite", "duckdb"] as const)
  for (const metadataBackend of ["json", "sqlite"] as const)
    test(`${engine}/${metadataBackend}: mapped controls, source policies, semantic exposure, CSV and restart`, async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-mapping-"));
      const source = join(dir, `source.${engine}`);
      const fixture =
        "CREATE TABLE sales(tenant TEXT,country TEXT,amount INTEGER); INSERT INTO sales VALUES('alpha','US',10),('alpha','CN',20),('beta','US',99999); CREATE TABLE targets(tenant TEXT,region TEXT,amount INTEGER); INSERT INTO targets VALUES('alpha','US',100),('alpha','CN',200),('beta','US',99999);";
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
        metadataBackend,
        adminToken: "mapping-administrator-private-32-characters",
        tokenSecret: "mapping-signature-private-32-characters",
        connectionKey: Buffer.alloc(32, 8).toString("base64"),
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
      const denied = (code: string) => (e: unknown) =>
        e instanceof ApiError && e.code === code;
      try {
        const connection = await admin.createConnection({
          name: engine,
          connectionString: `${engine}://${source}`,
        });
        const a = await admin.createDataset({
          name: "Sales",
          connectionId: connection.id,
          schema: "main",
          table: "sales",
          columns: ["tenant", "country", "amount"],
        });
        const b = await admin.createDataset({
          name: "Targets",
          connectionId: connection.id,
          schema: "main",
          table: "targets",
          columns: ["tenant", "region", "amount"],
        });
        const view = await admin.createSemanticView({
          name: "Target measures",
          datasetId: b.id,
          grain: { kind: "rows", keys: ["tenant", "region"] },
          dimensions: [
            {
              field: "region",
              label: "Region",
              type: "string",
              filterable: true,
            },
          ],
          metrics: [
            {
              id: "total",
              label: "Total",
              kind: "aggregate",
              op: "sum",
              field: "amount",
            },
          ],
        });
        const input: DashboardInput = {
          ...definition,
          charts: [
            {
              id: "a",
              title: "Sales",
              type: "bar",
              x: "country",
              y: "total",
              query: {
                datasetId: a.id,
                dimensions: ["country"],
                metrics: [{ op: "sum", field: "amount", as: "total" }],
                filters: [{ field: "amount", op: "gte", value: 5 }],
              },
            },
            {
              id: "b",
              title: "Targets",
              type: "metric",
              query: {
                datasetId: b.id,
                semantic: { viewId: view.id, metrics: ["total"] },
              },
            },
            {
              id: "c",
              title: "Unaffected",
              type: "metric",
              query: {
                datasetId: a.id,
                metrics: [{ op: "sum", field: "amount", as: "total" }],
              },
            },
          ],
        };
        await assert.rejects(
          admin.createDashboard({
            ...input,
            filters: [
              {
                ...input.filters![0],
                targets: [{ chartId: "b", field: "tenant" }],
              },
            ],
          }),
          denied("SEMANTIC_FILTER_FORBIDDEN"),
        );
        await assert.rejects(
          admin.createDashboard({
            ...input,
            filters: [
              {
                ...input.filters![0],
                targets: [{ chartId: "a", field: "missing" }],
              },
            ],
          }),
          denied("INVALID_COLUMN"),
        );
        const dashboard = await admin.createDashboard(input);
        const session = await admin.createEmbed(dashboard.id, {
          allowedOrigins: ["https://renderer.example"],
          rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
        });
        const viewer = () =>
          createClient({
            baseUrl,
            token: session.token,
            fetch: (url, init) =>
              fetch(url, {
                ...init,
                headers: {
                  ...init?.headers,
                  Origin: "https://renderer.example",
                },
              }),
          });
        const filters = [{ field: "market", op: "eq" as const, value: "US" }];
        assert.deepEqual(
          (await viewer().queryChart(dashboard.id, "a", filters)).rows.map(
            (row) => ({ ...row, total: Number(row.total) }),
          ),
          [{ country: "US", total: 10 }],
        );
        const result = await viewer().queryChart(dashboard.id, "b", filters);
        assert.equal(Number(result.rows[0].total), 100);
        assert.equal(queryResultToCsv(result), '"total"\r\n"100"\r\n');
        assert.equal(
          Number(
            (await viewer().queryChart(dashboard.id, "c", filters)).rows[0]
              .total,
          ),
          30,
        );
        for (const field of ["region", "tenant", "unknown"])
          await assert.rejects(
            viewer().queryChart(dashboard.id, "b", [
              { field, op: "eq", value: "US" },
            ]),
            denied("INVALID_FILTER"),
          );
        assert.equal(
          (
            await viewer().queryChart(dashboard.id, "a", [
              { field: "market", op: "eq", value: "US' OR 1=1 --" },
            ])
          ).rows.length,
          0,
        );
        await assert.rejects(
          admin.updateSemanticView(
            view.id,
            {
              name: view.name,
              datasetId: view.datasetId,
              grain: view.grain,
              dimensions: [{ ...view.dimensions[0], filterable: false }],
              metrics: view.metrics,
            },
            {
              expectedVersion: (
                await admin.getAssetRevision("semanticView", view.id)
              ).version,
            },
          ),
        );
        // A logical control named tenant must never rewrite the signed tenant field.
        const collision = await admin.createDashboard({
          ...input,
          filters: [{ ...input.filters![0], field: "tenant" }],
        });
        const collisionSession = await admin.createEmbed(collision.id, {
          allowedOrigins: ["https://renderer.example"],
          rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
        });
        const cviewer = createClient({
          baseUrl,
          token: collisionSession.token,
          fetch: (url, init) =>
            fetch(url, {
              ...init,
              headers: { ...init?.headers, Origin: "https://renderer.example" },
            }),
        });
        assert.equal(
          Number(
            (
              await cviewer.queryChart(collision.id, "b", [
                { field: "tenant", op: "eq", value: "US" },
              ])
            ).rows[0].total,
          ),
          100,
        );
        await stop();
        const state = await readMetadataSnapshot(config.dataDir);
        // Test this feature’s legacy envelope/graph independently of v24 history.
        delete state.assetHistory;
        assert.equal(state.schemaVersion, 26);
        assert.throws(() => parseMetadata({ ...state, schemaVersion: 17 }));
        const broken = structuredClone(state);
        broken.datasets.find((ds) => ds.id === b.id)!.columns = [
          "tenant",
          "amount",
        ];
        assert.throws(() => parseMetadata(broken));
        server = await createServer(config);
        baseUrl = await start();
        admin = createClient({ baseUrl, token: config.adminToken });
        assert.equal(
          Number(
            (await viewer().queryChart(dashboard.id, "b", filters)).rows[0]
              .total,
          ),
          100,
        );
      } finally {
        if (server.listening) await stop();
        await rm(dir, { recursive: true, force: true });
      }
    });
