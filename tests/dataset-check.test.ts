import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Catalog } from "@flash_board/schema";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";

test("dataset checks diagnose catalog drift without mutation and reject stale discovery results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-dataset-check-"));
  const token = randomBytes(32).toString("hex");
  const full: Catalog = {
    tables: [
      {
        schema: "main",
        name: "events",
        columns: [
          { name: "amount", type: "decimal" },
          { name: "tenant", type: "text" },
        ],
      },
    ],
  };
  let catalog = structuredClone(full),
    unavailable = false,
    calls = 0;
  let gate: { entered: () => void; promise: Promise<void> } | undefined;
  const hold = () => {
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => {
      enter = r;
    });
    const promise = new Promise<void>((r) => {
      release = r;
    });
    gate = { entered: enter, promise };
    return { entered, release };
  };
  const server = await createServer(
    {
      dataDir: dir,
      port: 0,
      adminToken: token,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      publicAppUrl: "http://localhost:4173",
    },
    {
      executor: {
        validateConnection() {},
        validateQuery() {},
        async test() {},
        async catalog() {
          calls++;
          if (unavailable) throw new Error("fixture://private-password");
          const snapshot = structuredClone(catalog),
            pending = gate;
          gate = undefined;
          if (pending) {
            pending.entered();
            await pending.promise;
          }
          return snapshot;
        },
        async execute() {
          throw new Error("No data execution expected");
        },
      },
    },
  );
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = createClient({ baseUrl, token });
    const connection = await client.createConnection({
      name: "Source",
      connectionString: "fixture://private-password",
    });
    const input = {
      name: "Events",
      connectionId: connection.id,
      schema: "main",
      table: "events",
      columns: ["amount", "tenant"],
    };
    const dataset = await client.createDataset(input);
    const dashboard = await client.createDashboard({
      title: "Report",
      charts: [
        {
          id: "table",
          title: "Events",
          type: "table",
          query: { datasetId: dataset.id },
        },
      ],
    });
    const session = await client.createEmbed(dashboard.id, {
      allowedOrigins: ["http://localhost:4173"],
    });
    const viewer = createClient({ baseUrl, token: session.token });
    const code = (expected: string) => (e: unknown) =>
      e instanceof ApiError && e.code === expected;
    const beforeCalls = calls;
    await assert.rejects(viewer.checkDataset(dataset.id), code("FORBIDDEN"));
    assert.equal(calls, beforeCalls);
    const before = await readFile(join(dir, "metadata.json"), "utf8");
    assert.equal((await client.checkDataset(dataset.id)).status, "ok");
    catalog.tables[0].columns = [
      { name: "tenant", type: "text" },
      { name: "new_amount", type: "decimal" },
    ];
    const drift = await client.checkDataset(dataset.id);
    assert.equal(drift.status, "drifted");
    assert.equal(drift.relationAvailable, true);
    assert.deepEqual(drift.missingColumns, ["amount"]);
    assert.deepEqual(drift.unregisteredColumns, ["new_amount"]);
    assert.deepEqual(drift.dependentDashboards, [
      { id: dashboard.id, title: "Report", chartIds: ["table"] },
    ]);
    assert.ok(!JSON.stringify(drift).includes("private-password"));
    catalog = { tables: [] };
    const absent = await client.checkDataset(dataset.id);
    assert.equal(absent.relationAvailable, false);
    assert.deepEqual(absent.missingColumns, input.columns);
    unavailable = true;
    await assert.rejects(
      client.checkDataset(dataset.id),
      (e: unknown) =>
        e instanceof ApiError &&
        e.code === "DATABASE_ERROR" &&
        !JSON.stringify(e).includes("private-password"),
    );
    unavailable = false;
    catalog = structuredClone(full);
    assert.equal(await readFile(join(dir, "metadata.json"), "utf8"), before);
    const updating = hold();
    const conflict = assert.rejects(
      client.checkDataset(dataset.id),
      code("DATASET_CHANGED"),
    );
    await updating.entered;
    await client.updateDataset(
      dataset.id,
      { ...input, name: "Renamed" },
      {
        expectedVersion: (await client.getAssetRevision("dataset", dataset.id))
          .version,
      },
    );
    updating.release();
    await conflict;
    const replacing = hold();
    const changedConnection = assert.rejects(
      client.checkDataset(dataset.id),
      code("CONNECTION_CHANGED"),
    );
    await replacing.entered;
    await client.updateConnection(connection.id, {
      connectionString: "fixture://replacement",
    });
    replacing.release();
    await changedConnection;
    await client.deleteDashboard(dashboard.id);
    const deleting = hold();
    const removed = assert.rejects(
      client.checkDataset(dataset.id),
      code("NOT_FOUND"),
    );
    await deleting.entered;
    await client.deleteDataset(dataset.id);
    deleting.release();
    await removed;
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
