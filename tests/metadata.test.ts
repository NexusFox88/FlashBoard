import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { createServer } from "../apps/server/src/index.js";
import { createClient } from "@flash_board/client";
const run = promisify(execFile);
test("metadata accepts previous unversioned format but rejects unsupported versions and dangling references", () => {
  assert.equal(
    parseMetadata({ connections: [], datasets: [], dashboards: [] })
      .schemaVersion,
    26,
  );
  assert.throws(() =>
    parseMetadata({
      schemaVersion: 27,
      connections: [],
      datasets: [],
      dashboards: [],
    }),
  );
  assert.throws(() =>
    parseMetadata({
      connections: [],
      datasets: [
        {
          id: "d",
          name: "D",
          connectionId: "missing",
          schema: "public",
          table: "a",
          columns: ["id"],
        },
      ],
      dashboards: [],
    }),
  );
  assert.throws(() =>
    parseMetadata({
      connections: [{ id: "c", name: "C", secret: "plaintext-password" }],
      datasets: [],
      dashboards: [],
    }),
  );
});
test("backup restores encrypted credentials, refuses overwrite and rejects damaged snapshots", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-backup-"));
  const dataDir = join(dir, "source");
  const config = {
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    publicAppUrl: "http://localhost:4170",
    port: 0,
    dataDir,
  };
  let observed = "";
  const executor = {
    validateConnection() {},
    validateQuery() {},
    async test(c: string) {
      observed = c;
    },
    async catalog() {
      return { tables: [] };
    },
    async execute() {
      return { columns: [], rows: [], rowCount: 0, truncated: false };
    },
  };
  let server = await createServer(config, { executor });
  const start = async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      token: config.adminToken,
    });
  };
  let client = await start();
  const backup = join(dir, "backup.json"),
    destination = join(dir, "restored");
  const script = resolve("scripts/backup.mjs");
  try {
    const conn = await client.createConnection({
      name: "Encrypted",
      connectionString: "service://private-password",
    });
    for (const command of ["create", "restore"]) {
      await assert.rejects(
        run(process.execPath, [script, command, dataDir, backup, "--dry-run"]),
        (error: any) => {
          assert.equal(JSON.parse(error.stderr).error.code, "INVALID_USAGE");
          return true;
        },
      );
      await assert.rejects(stat(backup), { code: "ENOENT" });
    }
    await run(process.execPath, [script, "create", dataDir, backup]);
    const bytes = await readFile(backup, "utf8");
    assert.ok(!bytes.includes("private-password"));
    assert.ok(!bytes.includes(config.connectionKey));
    await assert.rejects(
      run(process.execPath, [script, "create", dataDir, backup]),
    );
    assert.equal(await readFile(backup, "utf8"), bytes);
    await run(process.execPath, [script, "restore", backup, destination], {
      env: { CONNECTION_KEY: config.connectionKey },
    });
    await assert.rejects(
      run(process.execPath, [script, "restore", backup, destination], {
        env: { CONNECTION_KEY: config.connectionKey },
      }),
    );
    await new Promise<void>((r) => server.close(() => r()));
    server = await createServer(
      { ...config, dataDir: destination },
      { executor },
    );
    client = await start();
    assert.equal((await client.listConnections())[0].id, conn.id);
    await client.testConnection(conn.id);
    assert.equal(observed, "service://private-password");
    const damaged = JSON.parse(bytes);
    damaged.metadata += " ";
    await writeFile(join(dir, "damaged.json"), JSON.stringify(damaged));
    await assert.rejects(
      run(process.execPath, [
        script,
        "restore",
        join(dir, "damaged.json"),
        join(dir, "bad"),
      ]),
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("persisted aggregate filters retain metric semantics and reject source-field predicates", () => {
  const state = {
    schemaVersion: 1,
    connections: [
      { id: "c", name: "C", secret: Buffer.alloc(32).toString("base64") },
    ],
    datasets: [
      {
        id: "d",
        name: "D",
        connectionId: "c",
        schema: "main",
        table: "events",
        columns: ["customer"],
      },
    ],
    dashboards: [
      {
        id: "dash",
        title: "Unique customers",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        charts: [
          {
            id: "unique",
            title: "Unique",
            type: "metric",
            query: {
              datasetId: "d",
              metrics: [
                { field: "customer", op: "count_distinct", as: "unique" },
              ],
              aggregateFilters: [{ field: "unique", op: "gt", value: 1 }],
            },
          },
        ],
      },
    ],
  };
  assert.equal(
    parseMetadata(state).dashboards[0].charts[0].query.aggregateFilters![0]
      .field,
    "unique",
  );
  state.dashboards[0].charts[0].query.aggregateFilters[0].field = "customer";
  assert.throws(() => parseMetadata(state), /Invalid or unsupported metadata/);
});
