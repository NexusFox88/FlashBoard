import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/src/index.js";
import {
  createClient,
  ApiError,
  type SemanticViewInput,
} from "@flash_board/client";

for (const backend of ["json", "sqlite"] as const) {
  test(`${backend}: metric discovery resolves dependencies, scopes, revisions and actual queries`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-metric-discovery-"));
    const source = join(dir, "orders.sqlite");
    const db = new Database(source);
    db.exec(
      "CREATE TABLE orders(id INTEGER, amount INTEGER, status TEXT); INSERT INTO orders VALUES(1,10,'paid'),(2,30,'paid'),(3,999,'refunded')",
    );
    db.close();
    const config = {
      dataDir: join(dir, "state"),
      metadataBackend: backend,
      port: 0,
      adminToken: "metric-catalog-private-administrator-token",
      tokenSecret: "metric-catalog-private-signature-token",
      connectionKey: Buffer.alloc(32, 7).toString("base64"),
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
    const errorCode = (code: string) => (e: unknown) =>
      e instanceof ApiError && e.code === code;
    try {
      const connection = await admin.createConnection({
        name: "Orders",
        connectionString: `sqlite://${source}`,
      });
      const other = await admin.createConnection({
        name: "Other tenant",
        connectionString: `sqlite://${source}`,
      });
      const input = {
        name: "Orders",
        connectionId: connection.id,
        schema: "main",
        table: "orders",
        columns: ["id", "amount", "status"],
      };
      const dataset = await admin.createDataset(input);
      const otherDataset = await admin.createDataset({
        ...input,
        connectionId: other.id,
      });
      const definition: SemanticViewInput = {
        name: "Commerce",
        datasetId: dataset.id,
        grain: { kind: "rows", keys: ["id"] },
        dimensions: [],
        where: { field: "status", op: "eq", value: "paid" },
        metrics: [
          {
            id: "revenue",
            label: "Revenue",
            description: "Paid sales amount",
            kind: "aggregate",
            op: "sum",
            field: "amount",
          },
          { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
          {
            id: "aov",
            label: "Average order value",
            kind: "ratio",
            numerator: "revenue",
            denominator: "orders",
          },
          {
            id: "doubled",
            label: "Double average",
            kind: "calculation",
            op: "multiply",
            left: { metric: "aov" },
            right: { value: 2 },
          },
          {
            id: "self_ratio",
            label: "Self ratio",
            kind: "ratio",
            numerator: "doubled",
            denominator: "doubled",
          },
        ],
      };
      const view = await admin.createSemanticView(definition);
      const hidden = await admin.createSemanticView({
        ...definition,
        name: "Hidden catalog",
        datasetId: otherDataset.id,
      });
      const query = {
        datasetId: dataset.id,
        semantic: { viewId: view.id, metrics: ["doubled"] },
      };
      const chart = {
        id: "average",
        title: "Double average",
        type: "metric" as const,
        y: "doubled",
        query,
      };
      const dashboard = await admin.createDashboard({
        title: "Customer analytics",
        charts: [chart],
      });
      const mixed = await admin.createDashboard({
        title: "Mixed private analytics",
        charts: [
          chart,
          {
            ...chart,
            id: "other",
            query: {
              datasetId: otherDataset.id,
              semantic: { viewId: hidden.id, metrics: ["doubled"] },
            },
          },
        ],
      });
      const issued = await admin.createServiceCredential({
        name: "Discover models",
        scopes: ["datasets:read"],
        connectionIds: [connection.id],
        expiresIn: 300,
      });
      const scoped = createClient({ baseUrl, token: issued.token });
      const all = await scoped.listMetrics();
      assert.equal(all.items.length, 5);
      assert.ok(
        all.items.every((m) => m.viewId === view.id && m.viewVersion === 1),
      );
      assert.equal(all.nextOffset, null);
      assert.deepEqual(
        (await scoped.listMetrics({ search: "PAID SALES" })).items.map(
          (m) => m.id,
        ),
        ["revenue"],
      );
      assert.equal(
        (await scoped.listMetrics({ viewId: hidden.id })).items.length,
        0,
      );
      let offset = 0;
      const paged: string[] = [];
      for (;;) {
        const page = await scoped.listMetrics({ limit: 2, offset });
        paged.push(...page.items.map((m) => m.id));
        if (page.nextOffset === null) break;
        offset = page.nextOffset;
      }
      assert.deepEqual(
        paged,
        all.items.map((m) => m.id),
      );
      const detail = await scoped.getMetric(view.id, "doubled");
      assert.deepEqual(detail.dependencies, {
        direct: ["aov"],
        transitive: ["aov", "orders", "revenue"],
      });
      assert.deepEqual(detail.dependents, ["self_ratio"]);
      assert.deepEqual(detail.sourceFields, ["amount", "status"]);
      assert.equal(detail.lineage, "declared-dataset-fields");
      assert.equal(detail.datasetVersion, 1);
      assert.deepEqual(detail.usages, [
        {
          dashboardId: dashboard.id,
          chartId: "average",
          selectedMetricIds: ["doubled"],
          direct: true,
        },
      ]);
      const revenue = await scoped.getMetric(view.id, "revenue");
      assert.deepEqual(revenue.dependencies, { direct: [], transitive: [] });
      assert.deepEqual(revenue.dependents, ["aov", "doubled", "self_ratio"]);
      assert.equal(revenue.usages[0]!.direct, false);
      assert.equal(revenue.usages.length, 1);
      assert.equal(
        (await admin.getMetric(view.id, "revenue")).usages.length,
        2,
      );
      assert.ok(!JSON.stringify(revenue).includes(mixed.id));
      assert.ok(!JSON.stringify(revenue).includes(source));
      assert.deepEqual(
        (await scoped.getMetric(view.id, "self_ratio")).dependencies.direct,
        ["doubled"],
      );
      assert.equal(Number((await admin.query(query)).rows[0]!.doubled), 40);
      await assert.rejects(
        scoped.getMetric(hidden.id, "revenue"),
        errorCode("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        scoped.getMetric(view.id, "missing"),
        errorCode("NOT_FOUND"),
      );
      await assert.rejects(
        scoped.listMetrics({ limit: 101 }),
        errorCode("VALIDATION_ERROR"),
      );
      const noScope = await admin.createServiceCredential({
        name: "Query only",
        scopes: ["queries:execute"],
        connectionIds: [connection.id],
        expiresIn: 300,
      });
      await assert.rejects(
        createClient({ baseUrl, token: noScope.token }).listMetrics(),
        errorCode("INSUFFICIENT_SCOPE"),
      );
      const embed = await admin.createEmbed(dashboard.id, {
        allowedOrigins: ["https://host.example"],
      });
      const viewer = createClient({ baseUrl, token: embed.token });
      await assert.rejects(viewer.listMetrics(), errorCode("FORBIDDEN"));
      await assert.rejects(
        viewer.getMetric(view.id, "revenue"),
        errorCode("FORBIDDEN"),
      );
      const output = await promisify(execFile)(
        process.execPath,
        [
          join(process.cwd(), "packages/cli/dist/index.js"),
          "metrics",
          "get",
          view.id,
          "revenue",
        ],
        {
          env: {
            ...process.env,
            FLASHBOARD_URL: baseUrl,
            FLASHBOARD_TOKEN: issued.token,
          },
        },
      );
      assert.deepEqual(JSON.parse(output.stdout), revenue);
      await admin.updateSemanticView(
        view.id,
        { ...definition, name: "Commerce renamed" },
        { expectedVersion: 1 },
      );
      assert.equal((await scoped.getMetric(view.id, "revenue")).viewVersion, 2);
      await stop();
      server = await createServer(config);
      baseUrl = await start();
      admin = createClient({ baseUrl, token: config.adminToken });
      const restarted = await admin.getMetric(view.id, "revenue");
      assert.equal(restarted.viewVersion, 2);
      assert.equal(restarted.viewName, "Commerce renamed");
      assert.deepEqual(restarted.dependents, revenue.dependents);
    } finally {
      await stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
}
