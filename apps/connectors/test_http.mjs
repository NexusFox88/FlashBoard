import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer, UpstreamExecutor } from "../server/dist/index.js";
import { createClient, ApiError } from "@flashboard/client";

const python = process.env.CONNECTOR_PYTHON;
const credential = process.env.TEST_DATABASE_URL;
if (!python || !credential)
  throw new Error("Set CONNECTOR_PYTHON and dedicated TEST_DATABASE_URL");

test("real upstream executor preserves saved dashboard and embed scope over HTTP", async () => {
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
    { executor: new UpstreamExecutor(python, ["public"]) },
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const admin = createClient({ baseUrl, token: adminToken });
    const connectors = await admin.listConnectors();
    const postgres = connectors.find(
      (item) => item.id === "upstream-postgresql",
    );
    assert.ok(postgres.schemes.includes("postgresql"));
    assert.ok(postgres.schemes.includes("postgresql+psycopg2"));
    assert.ok(postgres.upstream.drivers.includes("psycopg2"));
    assert.equal(postgres.upstream.verification, "not-certified");
    assert.equal(postgres.capabilities, null);
    assert.ok(connectors.some((item) => item.schemes.length === 0));
    const connection = await admin.createConnection({
      name: "Upstream fixture",
      connectionString: credential,
    });
    await admin.testConnection(connection.id);
    assert.deepEqual(
      await admin.getConnectionConnector(connection.id),
      postgres,
    );
    assert.ok(!JSON.stringify(connectors).includes(credential));
    const dataset = await admin.createDataset({
      name: "Sales",
      connectionId: connection.id,
      schema: "public",
      table: "sales",
      columns: ["tenant_id", "country", "revenue"],
    });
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
            metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
            where: {
              any: [
                { field: "tenant_id", op: "eq", value: "beta" },
                { field: "tenant_id", op: "eq", value: "alpha" },
              ],
            },
          },
        },
      ],
    });
    const session = await admin.createEmbed(dashboard.id, {
      allowedOrigins: [origin],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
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
      "5400.00",
    );
    assert.equal(
      (
        await viewer.queryChart(dashboard.id, "total", [
          { field: "country", op: "eq", value: "CN" },
        ])
      ).rows[0].revenue,
      "2400.00",
    );
    await assert.rejects(
      viewer.queryChart(dashboard.id, "total", [
        { field: "tenant_id", op: "eq", value: "beta" },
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
    await assert.rejects(
      admin.validateQuery({
        datasetId: dataset.id,
        filters: [{ field: "country", op: "contains", value: "US" }],
      }),
      (error) =>
        error instanceof ApiError && error.code === "UNSUPPORTED_QUERY",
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
