import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  stat,
  access,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import {
  encryptCredential,
  decryptCredential,
} from "../apps/server/src/credential-crypto.js";
import { acquireDirectoryLease } from "../apps/server/src/directory-lease.js";
import { createServer } from "../apps/server/src/index.js";
import { createClient } from "@flash_board/client";
const run = promisify(execFile);
const script = resolve("scripts/rotate-connection-key.mjs");
const rotate = (
  source: string,
  target: string,
  oldKey: Buffer,
  newKey: Buffer,
) =>
  run(process.execPath, [script, source, target], {
    env: {
      ...process.env,
      CONNECTION_KEY: oldKey.toString("base64"),
      NEW_CONNECTION_KEY: newKey.toString("base64"),
    },
  });
const fixtures = [
  "postgresql://reader:synthetic-private@localhost/reporting",
  "mysql://reader:synthetic-private@localhost/reporting",
  "duckdb:///synthetic-private/reporting.duckdb",
  "clickhouses://reader:synthetic-private@localhost/reporting",
];

test("offline rotation preserves source, privately re-encrypts every connector and refuses unsafe inputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-rotation-")),
    source = join(dir, "source"),
    target = join(dir, "target");
  const oldKey = randomBytes(32),
    newKey = randomBytes(32);
  await mkdir(source, { mode: 0o700 });
  const state = {
    schemaVersion: 11,
    connections: fixtures.map((credential, i) => ({
      id: String(i),
      name: `Connection ${i}`,
      secret: encryptCredential(credential, oldKey),
    })),
    datasets: [],
    dashboards: [],
  };
  const original = JSON.stringify(state);
  await writeFile(join(source, "metadata.json"), original, { mode: 0o600 });
  async function rejected(
    destination: string,
    code: string,
    key = oldKey,
    next = newKey,
  ) {
    try {
      await rotate(source, destination, key, next);
      assert.fail("Rotation should fail");
    } catch (error) {
      const e = error as Error & { stdout: string; stderr: string };
      assert.equal(e.stdout, "");
      assert.equal(JSON.parse(e.stderr).error.code, code);
      for (const secret of [
        ...fixtures,
        oldKey.toString("base64"),
        newKey.toString("base64"),
      ])
        assert.ok(!e.stderr.includes(secret));
      assert.equal(
        await readFile(join(source, "metadata.json"), "utf8"),
        original,
      );
    }
  }
  try {
    const release = acquireDirectoryLease(source);
    try {
      await rejected(target, "SOURCE_UNAVAILABLE");
    } finally {
      release();
    }
    await rejected(target, "UNCHANGED_KEY", oldKey, oldKey);
    await rejected(target, "INVALID_KEY", Buffer.alloc(1), newKey);
    await rejected(
      target,
      "CREDENTIAL_DECRYPTION_FAILED",
      randomBytes(32),
      newKey,
    );
    await assert.rejects(access(target));
    const { stdout, stderr } = await rotate(source, target, oldKey, newKey);
    assert.equal(stderr, "");
    assert.deepEqual(JSON.parse(stdout), {
      rotated: true,
      connections: 4,
      schemaVersion: 11,
      sourceUnchanged: true,
      requiresNewConnectionKey: true,
      embedSigningKeyChanged: false,
    });
    assert.equal(
      await readFile(join(source, "metadata.json"), "utf8"),
      original,
    );
    const rotated = JSON.parse(
      await readFile(join(target, "metadata.json"), "utf8"),
    );
    assert.equal((await stat(target)).mode & 0o777, 0o700);
    assert.equal(
      (await stat(join(target, "metadata.json"))).mode & 0o777,
      0o600,
    );
    await assert.rejects(access(join(source, ".writer-lock")));
    await assert.rejects(access(join(target, ".writer-lock")));
    for (let i = 0; i < fixtures.length; i++) {
      assert.equal(
        decryptCredential(rotated.connections[i].secret, newKey),
        fixtures[i],
      );
      assert.notEqual(
        rotated.connections[i].secret,
        state.connections[i].secret,
      );
      assert.throws(() =>
        decryptCredential(rotated.connections[i].secret, oldKey),
      );
      assert.equal(
        decryptCredential(state.connections[i].secret, oldKey),
        fixtures[i],
      );
      assert.ok(!JSON.stringify(rotated).includes(fixtures[i]));
    }
    const saved = await readFile(join(target, "metadata.json"), "utf8");
    await rejected(target, "TARGET_EXISTS");
    assert.equal(await readFile(join(target, "metadata.json"), "utf8"), saved);
    const observed: string[] = [];
    const adminToken = randomBytes(32).toString("hex");
    const server = await createServer(
      {
        dataDir: target,
        connectionKey: newKey.toString("base64"),
        adminToken,
        tokenSecret: randomBytes(32).toString("hex"),
        port: 0,
      },
      {
        executor: {
          validateConnection() {},
          validateQuery() {},
          async test(uri) {
            observed.push(uri);
          },
          async catalog() {
            return { tables: [] };
          },
          async execute() {
            return { columns: [], rows: [], rowCount: 0, truncated: false };
          },
        },
      },
    );
    // Successful loading also proves rotation did not leave a stale destination lock.
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const admin = createClient({
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        token: adminToken,
      });
      for (const connection of state.connections)
        await admin.testConnection(connection.id);
      assert.deepEqual(observed, fixtures);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
    const corrupted = structuredClone(state);
    const bytes = Buffer.from(corrupted.connections[3].secret, "base64");
    bytes[15] ^= 1;
    corrupted.connections[3].secret = bytes.toString("base64");
    await writeFile(join(source, "metadata.json"), JSON.stringify(corrupted));
    await assert.rejects(
      rotate(source, join(dir, "corrupt-target"), oldKey, newKey),
      (error: unknown) =>
        JSON.parse((error as { stderr: string }).stderr).error.code ===
        "CREDENTIAL_DECRYPTION_FAILED",
    );
    await assert.rejects(access(join(dir, "corrupt-target")));
    assert.equal(
      await readFile(join(source, "metadata.json"), "utf8"),
      JSON.stringify(corrupted),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  "rotated real PostgreSQL credentials preserve dashboard revisions, scoped sessions and rollback source",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-rotation-pg-"));
    const oldKey = randomBytes(32),
      newKey = randomBytes(32);
    const config = {
      dataDir: join(dir, "source"),
      adminToken: randomBytes(32).toString("hex"),
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: oldKey.toString("base64"),
      port: 0,
      publicAppUrl: "http://localhost:4173",
    };
    let server = await createServer(config);
    const start = async () => {
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    };
    let baseUrl = await start();
    let admin = createClient({ baseUrl, token: config.adminToken });
    try {
      const connection = await admin.createConnection({
        name: "Rotation PostgreSQL",
        connectionString: process.env.TEST_DATABASE_URL!,
      });
      const dataset = await admin.createDataset({
        name: "Sales",
        connectionId: connection.id,
        schema: "public",
        table: "sales",
        columns: ["country", "revenue", "tenant_id"],
      });
      const dashboard = await admin.createDashboard({
        title: "Rotation",
        filters: [{ field: "country", label: "Country", type: "text" }],
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric",
            y: "total",
            query: {
              datasetId: dataset.id,
              metrics: [{ field: "revenue", op: "sum", as: "total" }],
            },
          },
        ],
      });
      const session = await admin.createEmbed(dashboard.id, {
        allowedOrigins: [config.publicAppUrl],
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      await new Promise<void>((r) => server.close(() => r()));
      await rotate(config.dataDir, join(dir, "rotated"), oldKey, newKey);
      for (const target of [
        {
          dataDir: join(dir, "rotated"),
          connectionKey: newKey.toString("base64"),
        },
        { dataDir: config.dataDir, connectionKey: config.connectionKey },
      ]) {
        server = await createServer({ ...config, ...target });
        baseUrl = await start();
        admin = createClient({ baseUrl, token: config.adminToken });
        await admin.testConnection(connection.id);
        assert.deepEqual(await admin.getDashboard(dashboard.id), dashboard);
        const viewer = createClient({
          baseUrl,
          token: session.token,
          fetch: (url, init) => {
            const headers = new Headers(init?.headers);
            headers.set("Origin", config.publicAppUrl);
            return fetch(url, { ...init, headers });
          },
        });
        assert.equal(
          Number(
            (await viewer.queryChart(dashboard.id, "total")).rows[0].total,
          ),
          5400,
        );
        assert.equal(
          Number(
            (
              await viewer.queryChart(dashboard.id, "total", [
                { field: "country", op: "eq", value: "US" },
              ])
            ).rows[0].total,
          ),
          3000,
        );
        await new Promise<void>((r) => server.close(() => r()));
      }
    } finally {
      if (server.listening)
        await new Promise<void>((r) => server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
