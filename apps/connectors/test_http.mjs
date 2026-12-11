import { connectorFixture } from "./test-fixtures.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer, UpstreamExecutor } from "../server/dist/index.js";
import { createClient, ApiError } from "@flash_board/client";

const python = process.env.CONNECTOR_PYTHON;
const fixture = connectorFixture();
const { backend } = fixture;
const credential = fixture.credential;
if (!python || !credential)
  throw new Error(
    "Set CONNECTOR_PYTHON and the selected dedicated fixture URL",
  );

test(`real extracted ${backend} executor preserves saved dashboard and embed scope over HTTP`, async () => {
  const directory = await mkdtemp(join(tmpdir(), "flashboard-upstream-http-"));
  const adminToken = randomBytes(32).toString("hex");
  const origin = "http://localhost:4173";
  const server = await createServer(
    {
      adminToken,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      dataDir: directory,
      publicAppUrl: origin,
      port: 0,
    },
    { executor: new UpstreamExecutor(python, [fixture.schema]) },
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const admin = createClient({ baseUrl, token: adminToken });
    for (const [scheme, code] of [
      ["unknown", "CONNECTOR_NOT_FOUND"],
      ["postgresql+notinstalled", "DRIVER_UNAVAILABLE"],
    ]) {
      const unavailable = await admin.createConnection({
        name: "Setup diagnostic fixture",
        connectionString: `${scheme}://private-user:private-password@private-host/db`,
      });
      for (const operation of [
        () => admin.testConnection(unavailable.id),
        () => admin.catalog(unavailable.id),
      ]) {
        await assert.rejects(
          operation(),
          (error) =>
            error instanceof ApiError &&
            error.code === code &&
            !JSON.stringify(error).includes("private-"),
        );
      }
    }
    const connectors = await admin.listConnectors();
    const descriptor = connectors.find(
      (item) => item.id === `upstream-${backend}`,
    );
    assert.ok(descriptor);
    for (const scheme of fixture.schemes)
      assert.ok(descriptor.schemes.includes(scheme));
    assert.ok(descriptor.upstream.drivers.includes(fixture.driver));
    for (const scheme of fixture.schemes) {
      const routes = descriptor.upstream.routes.filter(
        (route) => route.scheme === scheme,
      );
      assert.equal(routes.length, 1);
      assert.equal(routes[0].driver, fixture.driver);
      assert.ok(
        routes[0].implementation.endsWith(
          backend === "trino" ? ".TrinoEngineSpec" : ".PostgresEngineSpec",
        ),
      );
      assert.deepEqual(routes[0].extractionGaps, []);
    }
    assert.equal(descriptor.upstream.verification, "not-certified");
    assert.equal(descriptor.capabilities, null);
    assert.ok(connectors.some((item) => item.schemes.length === 0));
    const connection = await admin.createConnection({
      name: "Upstream fixture",
      connectionString: credential,
    });
    await admin.testConnection(connection.id);
    assert.deepEqual(
      await admin.getConnectionConnector(connection.id),
      descriptor,
    );
    assert.ok(!JSON.stringify(connectors).includes(credential));
    const dataset = await admin.createDataset({
      name: "Sales",
      connectionId: connection.id,
      schema: fixture.schema,
      table: fixture.table,
      columns: [fixture.tenant, "country", fixture.amount],
    });
    const model = {
      name: "Grain verification",
      datasetId: dataset.id,
      grain: {
        kind: "rows",
        keys: [fixture.tenant, "country", fixture.amount],
      },
      dimensions: [{ field: "country", label: "Country", type: "string" }],
      metrics: [
        {
          id: "revenue",
          label: "Revenue",
          kind: "aggregate",
          op: "sum",
          field: fixture.amount,
        },
      ],
      where: { field: fixture.tenant, op: "eq", value: "alpha" },
    };
    const view = await admin.createSemanticView(model);
    const grain = await admin.checkSemanticView(view.id);
    assert.equal(grain.status, "valid");
    assert.equal(grain.sourceRows, backend === "postgresql" ? "4" : "3");
    assert.equal(grain.nullKeyRows, "0");
    assert.equal(grain.duplicateKeyFound, false);
    assert.equal(grain.persisted, false);
    const wrongGrain = await admin.createSemanticView({
      ...model,
      name: "Duplicate grain",
      grain: { kind: "rows", keys: [fixture.tenant] },
    });
    const invalid = await admin.checkSemanticView(wrongGrain.id);
    assert.equal(invalid.status, "invalid");
    assert.equal(invalid.duplicateKeyFound, true);
    assert.equal(invalid.sourceRows, grain.sourceRows);
    const dashboard = await admin.createDashboard({
      title: "Upstream embedding",
      filters: [{ field: "country", label: "Country", type: "text" }],
      charts: [
        {
          id: "total",
          title: "Revenue",
          type: "metric",
          query: {
            datasetId: dataset.id,
            metrics: [{ field: fixture.amount, op: "sum", as: "revenue" }],
            where: {
              any: [
                { field: fixture.tenant, op: "eq", value: "beta" },
                { field: fixture.tenant, op: "eq", value: "alpha" },
              ],
            },
          },
        },
      ],
    });
    const session = await admin.createEmbed(dashboard.id, {
      allowedOrigins: [origin],
      rowFilters: [{ field: fixture.tenant, op: "eq", value: "alpha" }],
    });
    const viewer = createClient({
      baseUrl,
      token: session.token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", origin);
        return fetch(url, { ...init, headers });
      },
    });
    assert.equal(
      (await viewer.queryChart(dashboard.id, "total")).rows[0].revenue,
      fixture.total,
    );
    assert.equal(
      (
        await viewer.queryChart(dashboard.id, "total", [
          { field: "country", op: "eq", value: "CN" },
        ])
      ).rows[0].revenue,
      fixture.filtered,
    );
    await assert.rejects(
      viewer.queryChart(dashboard.id, "total", [
        { field: fixture.tenant, op: "eq", value: "beta" },
      ]),
      ApiError,
    );
    const wrongOrigin = await fetch(
      `${baseUrl}/api/dashboards/${dashboard.id}`,
      {
        headers: {
          Authorization: `Bearer ${session.token}`,
          Origin: "https://wrong.example",
        },
      },
    );
    assert.equal(wrongOrigin.status, 403);
    await admin.validateQuery({
      datasetId: dataset.id,
      filters: [{ field: "country", op: "contains", value: "C" }],
    });
    assert.equal(
      (
        await viewer.queryChart(dashboard.id, "total", [
          { field: "country", op: "contains", value: "C" },
        ])
      ).rows[0].revenue,
      fixture.filtered,
    );
    assert.equal(
      (
        await viewer.queryChart(dashboard.id, "total", [
          { field: "country", op: "contains", value: "%" },
        ])
      ).rows[0].revenue,
      null,
    );
    await assert.rejects(
      admin.validateQuery({
        datasetId: dataset.id,
        dimensions: ["secret_column"],
      }),
      (error) => error instanceof ApiError && error.code === "INVALID_COLUMN",
    );
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(directory, { recursive: true, force: true });
  }
});
