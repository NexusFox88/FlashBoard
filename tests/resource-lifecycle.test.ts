import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flashboard/client";
import type { DataExecutor } from "../apps/server/src/data/executor.js";

test("resource lifecycle: dependencies, embed denial, deletion persistence and in-flight registration", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "flashboard-lifecycle-"));
  const config = {
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    dataDir,
    publicAppUrl: "http://localhost:4173",
    port: 0,
  };
  let catalogGate: Promise<void> | undefined;
  let catalogEntered: () => void = () => {};
  const executor: DataExecutor = {
    validateConnection() {},
    validateQuery() {},
    async test() {},
    async catalog() {
      catalogEntered();
      await catalogGate;
      return {
        tables: [
          {
            schema: "public",
            name: "report",
            columns: [{ name: "amount", type: "number" }],
          },
        ],
      };
    },
    async execute() {
      return {
        columns: ["amount"],
        rows: [{ amount: 10 }],
        rowCount: 1,
        truncated: false,
      };
    },
  };
  let server = await createServer(config, { executor });
  const start = async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const close = () => new Promise<void>((r) => server.close(() => r()));
  let baseUrl = await start();
  let client = createClient({ baseUrl, token: config.adminToken });
  const code = (expected: string) => (error: unknown) =>
    error instanceof ApiError && error.code === expected;
  try {
    const conn = await client.createConnection({
      name: "Database",
      connectionString: "service://secret",
    });
    const input = {
      name: "Report",
      connectionId: conn.id,
      schema: "public",
      table: "report",
      columns: ["amount"],
    };
    const ds = await client.createDataset(input);
    const definition = {
      title: "Dashboard",
      charts: [
        {
          id: "metric",
          title: "Amount",
          type: "metric" as const,
          query: { datasetId: ds.id },
        },
      ],
    };
    const dashboard = await client.createDashboard(definition);
    const session = await client.createEmbed(dashboard.id, {
      allowedOrigins: ["http://localhost:4173"],
    });
    const viewer = createClient({
      baseUrl,
      token: session.token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", "http://localhost:4173");
        return fetch(url, { ...init, headers });
      },
    });
    for (const action of [
      () => viewer.deleteConnection(conn.id),
      () => viewer.deleteDataset(ds.id),
      () => viewer.deleteDashboard(dashboard.id),
    ])
      await assert.rejects(action(), code("FORBIDDEN"));
    await assert.rejects(
      client.deleteConnection(conn.id),
      (e: unknown) =>
        e instanceof ApiError &&
        e.status === 409 &&
        (e.details as { dependents: { id: string }[] }).dependents[0].id ===
          ds.id,
    );
    await assert.rejects(client.deleteDataset(ds.id), code("RESOURCE_IN_USE"));
    assert.equal((await viewer.queryChart(dashboard.id, "metric")).rowCount, 1);
    assert.deepEqual(await client.deleteDashboard(dashboard.id), {
      deleted: true,
      id: dashboard.id,
    });
    await assert.rejects(viewer.getDashboard(dashboard.id), code("NOT_FOUND"));
    await assert.rejects(
      client.deleteDashboard(dashboard.id),
      code("NOT_FOUND"),
    );
    await client.deleteDataset(ds.id);
    await client.deleteConnection(conn.id);
    await close();
    server = await createServer(config, { executor });
    baseUrl = await start();
    client = createClient({ baseUrl, token: config.adminToken });
    assert.deepEqual(await client.listConnections(), []);
    assert.deepEqual(await client.listDatasets(), []);
    assert.deepEqual(await client.listDashboards(), []);
    const racing = await client.createConnection({
      name: "Concurrent registration",
      connectionString: "service://secret",
    });
    let release!: () => void;
    catalogGate = new Promise<void>((r) => (release = r));
    const entered = new Promise<void>((r) => (catalogEntered = r));
    const registration = client.createDataset({
      ...input,
      connectionId: racing.id,
    });
    const rejection = assert.rejects(registration, code("NOT_FOUND"));
    await entered;
    await client.deleteConnection(racing.id);
    release();
    await rejection;
    assert.deepEqual(await client.listDatasets(), []);
  } finally {
    await close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
