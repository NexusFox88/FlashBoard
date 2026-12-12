import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/src/index.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import { createClient, ApiError, type DatasetInput } from "@flash_board/client";

test("public joined dataset survives restart, isolates duplicate tenant keys and diagnoses actual key loss", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-joins-"));
  const file = join(dir, "source.db");
  const writer = new Database(file);
  writer.exec(`CREATE TABLE events(tenant TEXT, key INTEGER, amount INTEGER); CREATE TABLE labels(tenant TEXT,id INTEGER,label TEXT);
INSERT INTO events VALUES('alpha',1,10),('alpha',2,20),('alpha',3,30),('beta',1,90000);
INSERT INTO labels VALUES('alpha',1,'Retail'),('alpha',2,'Online'),('beta',1,'Private'),('beta',3,'Private');`);
  const config = {
    port: 0,
    dataDir: join(dir, "state"),
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    publicAppUrl: "http://localhost:4173",
  };
  const options = {
    adapters: [
      {
        id: "restricted",
        schemes: ["restricted"],
        capabilities: {
          aggregates: [],
          timeGrains: [],
          filterOperators: [],
          maxRows: 1000,
        },
        executor: {
          validateConnection() {},
          validateQuery() {
            throw new Error(
              "Unsupported join must not reach adapter validation",
            );
          },
          async test() {},
          async catalog() {
            return {
              tables: [
                {
                  schema: "main",
                  name: "events",
                  columns: ["tenant", "key", "amount"].map((name) => ({
                    name,
                    type: "text",
                  })),
                },
                {
                  schema: "main",
                  name: "labels",
                  columns: ["tenant", "id", "label"].map((name) => ({
                    name,
                    type: "text",
                  })),
                },
              ],
            };
          },
          async execute() {
            throw new Error(
              "Unsupported join must not reach adapter execution",
            );
          },
        },
      },
    ],
  };
  let server = await createServer(config, options);
  const listen = async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const viewerFor = (baseUrl: string, token: string) =>
    createClient({
      baseUrl,
      token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", config.publicAppUrl);
        return fetch(url, { ...init, headers });
      },
    });
  const code = (name: string) => (e: unknown) =>
    e instanceof ApiError && e.code === name;
  try {
    let baseUrl = await listen();
    let admin = createClient({ baseUrl, token: config.adminToken });
    const connection = await admin.createConnection({
      name: "Warehouse",
      connectionString: "sqlite://" + file,
    });
    const input: DatasetInput = {
      name: "Orders",
      connectionId: connection.id,
      schema: "main",
      table: "events",
      columns: ["tenant", "amount", "category"],
      joins: [
        {
          type: "left",
          schema: "main",
          table: "labels",
          on: [
            { base: "key", joined: "id" },
            { base: "tenant", joined: "tenant" },
          ],
          columns: [{ field: "label", as: "category" }],
        },
      ],
    };
    const malformed = structuredClone(input);
    malformed.joins![0].columns[0].as = "hidden";
    await assert.rejects(
      admin.createDataset(malformed),
      code("VALIDATION_ERROR"),
    );
    assert.equal((await admin.listDatasets()).length, 0);
    const dataset = await admin.createDataset(input);
    const dashboard = await admin.createDashboard({
      title: "Joined categories",
      filters: [{ field: "category", label: "Category", type: "text" }],
      charts: [
        {
          id: "rows",
          title: "Rows",
          type: "table",
          query: {
            datasetId: dataset.id,
            orderBy: [{ field: "amount", direction: "asc" }],
          },
        },
      ],
    });
    const session = await admin.createEmbed(dashboard.id, {
      allowedOrigins: [config.publicAppUrl],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    });
    let viewer = viewerFor(baseUrl, session.token);
    await assert.rejects(
      admin.updateConnection(connection.id, {
        connectionString: "restricted://warehouse",
      }),
      code("INCOMPATIBLE_CONNECTION"),
    );

    assert.deepEqual((await viewer.queryChart(dashboard.id, "rows")).rows, [
      { tenant: "alpha", amount: 10, category: "Retail" },
      { tenant: "alpha", amount: 20, category: "Online" },
      { tenant: "alpha", amount: 30, category: null },
    ]);
    await assert.rejects(
      admin.query({ datasetId: dataset.id, dimensions: ["key"] }),
      code("INVALID_COLUMN"),
    );
    await new Promise<void>((r) => server.close(() => r()));
    const state = JSON.parse(
      await readFile(join(config.dataDir, "metadata.json"), "utf8"),
    );
    assert.equal(state.schemaVersion, 26);
    assert.deepEqual(state.datasets[0].joins, input.joins);
    assert.equal(parseMetadata(state).datasets[0].joins?.length, 1);
    assert.throws(() => parseMetadata({ ...state, schemaVersion: 1 }));
    const { schemaVersion: _, ...unversioned } = state;
    assert.throws(() => parseMetadata(unversioned));
    const invalid = structuredClone(state);
    invalid.datasets[0].joins[0].columns[0].as = "unknown";
    assert.throws(() => parseMetadata(invalid));
    server = await createServer(config, options);
    baseUrl = await listen();
    admin = createClient({ baseUrl, token: config.adminToken });
    viewer = viewerFor(baseUrl, session.token);
    assert.equal(
      (
        await viewer.queryChart(dashboard.id, "rows", [
          { field: "category", op: "eq", value: "Private" },
        ])
      ).rowCount,
      0,
    );
    assert.equal((await viewer.queryChart(dashboard.id, "rows")).rowCount, 3);
    const before = await readFile(
      join(config.dataDir, "metadata.json"),
      "utf8",
    );
    writer.exec("ALTER TABLE labels DROP COLUMN id");
    const check = await admin.checkDataset(dataset.id);
    assert.equal(check.status, "drifted");
    assert.deepEqual(check.missingColumns, []);
    assert.deepEqual(check.relations![1].missingColumns, ["id"]);
    await assert.rejects(
      admin.updateConnection(connection.id, {
        connectionString: "sqlite://" + file,
      }),
      code("INCOMPATIBLE_CONNECTION"),
    );
    await assert.rejects(
      admin.updateDataset(dataset.id, input, {
        expectedVersion: (await admin.getAssetRevision("dataset", dataset.id))
          .version,
      }),
      code("INVALID_DATASET"),
    );
    assert.equal(
      await readFile(join(config.dataDir, "metadata.json"), "utf8"),
      before,
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    writer.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("joins require an explicit registered connector capability before validation or execution", async () => {
  let calls = 0;
  const executor = {
    validateConnection() {},
    validateQuery() {
      calls++;
    },
    async test() {},
    async catalog() {
      return { tables: [] };
    },
    async execute() {
      calls++;
      return { columns: [], rows: [], rowCount: 0, truncated: false };
    },
  };
  const dataset = {
    id: "d",
    name: "Join",
    connectionId: "c",
    schema: "main",
    table: "t",
    columns: ["x"],
    joins: [
      {
        type: "inner" as const,
        schema: "main",
        table: "u",
        on: [{ base: "id", joined: "id" }],
        columns: [{ field: "label", as: "x" }],
      },
    ],
  };
  for (const capabilities of [
    undefined,
    { aggregates: [], timeGrains: [], filterOperators: [], maxRows: 1000 },
  ]) {
    const routing = new RoutingExecutor(
      () => "custom://fixture",
      [{ id: "custom", schemes: ["custom"], executor, capabilities }],
    );
    assert.throws(
      () => routing.validateQuery({ datasetId: "d" }, dataset),
      /declared join support/,
    );
    assert.throws(
      () =>
        routing.execute("custom://fixture", { datasetId: "d" }, dataset, []),
      /declared join support/,
    );
  }
  assert.equal(calls, 0);
  const routing = new RoutingExecutor(
    () => "custom://fixture",
    [
      {
        id: "custom",
        schemes: ["custom"],
        executor,
        capabilities: {
          aggregates: [],
          timeGrains: [],
          filterOperators: [],
          maxRows: 1000,
          joins: true,
        },
      },
    ],
  );
  routing.validateQuery({ datasetId: "d" }, dataset);
  assert.equal(calls, 1);
});
