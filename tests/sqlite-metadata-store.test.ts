import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { openSQLiteMetadataStore } from "../apps/server/src/sqlite-metadata-store.js";
import { openConfiguredMetadataStore } from "../apps/server/src/metadata-store.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { encryptCredential } from "../apps/server/src/credential-crypto.js";
import { createServer } from "../apps/server/src/index.js";
import { once } from "node:events";

const connection = {
  id: "source",
  name: "Source",
  secret: Buffer.alloc(40).toString("base64"),
};
test("SQLite commits survive reopen, failed mutation rolls back, reads cannot mutate state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-sqlite-state-"));
  let store = await openSQLiteMetadataStore(dir);
  try {
    await store.mutate((s) => s.connections.push(connection));
    store.state.connections[0].name = "not persisted";
    const error = new Error("validation failure");
    await assert.rejects(
      store.mutate((s) => {
        s.connections = [];
        throw error;
      }),
      (e) => e === error,
    );
    await assert.rejects(
      store.mutate((s) => {
        s.connections.push(connection);
      }),
    );
    assert.equal(store.state.connections[0].name, "Source");
    assert.equal(store.state.connections.length, 1);
    assert.deepEqual(await readMetadataSnapshot(dir), store.state);
    assert.equal(
      (await stat(join(dir, "metadata.sqlite"))).mode & 0o777,
      0o600,
    );
    store.close();
    await assert.rejects(
      store.mutate(() => {}),
      { code: "METADATA_UNAVAILABLE" },
    );
    store = await openSQLiteMetadataStore(dir);
    assert.equal(store.state.connections[0].name, "Source");
    await assert.rejects(openSQLiteMetadataStore(dir), /locked/);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("SQLite rejects a future storage version without rewriting it", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-sqlite-future-"));
  try {
    const store = await openSQLiteMetadataStore(dir);
    store.close();
    const file = join(dir, "metadata.sqlite");
    const db = new Database(file);
    db.pragma("user_version = 999");
    db.close();
    const before = await readFile(file);
    await assert.rejects(openSQLiteMetadataStore(dir), /Cannot open/);
    assert.deepEqual(await readFile(file), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("SQLite failed commit rolls back and does not expose database errors", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-sqlite-failure-"));
  const store = await openSQLiteMetadataStore(dir);
  const db = new Database(join(dir, "metadata.sqlite"));
  try {
    await store.mutate((s) => s.connections.push(connection));
    db.exec(
      "CREATE TRIGGER fail_write BEFORE UPDATE ON metadata_state BEGIN SELECT RAISE(ABORT, 'private-path synthetic-secret'); END",
    );
    await assert.rejects(
      store.mutate((s) => {
        s.connections = [];
      }),
      (e: unknown) => {
        assert.equal((e as { code: string }).code, "METADATA_WRITE_FAILED");
        assert.doesNotMatch(String(e), /private-path|synthetic-secret/);
        return true;
      },
    );
    assert.equal(store.state.connections.length, 1);
    db.exec("DROP TRIGGER fail_write");
    await store.mutate((s) => {
      s.connections = [];
    });
    assert.equal(store.state.connections.length, 0);
  } finally {
    db.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("copy migration authenticates credentials, preserves source and supports backup/restore/rotation", async () => {
  const root = await mkdtemp(join(tmpdir(), "fb-sqlite-migrate-"));
  const key = Buffer.alloc(32, 7);
  const state = {
    schemaVersion: 26,
    connections: [
      { ...connection, secret: encryptCredential("synthetic", key) },
    ],
    datasets: [],
    dashboards: [],
  };
  const source = JSON.stringify(state);
  const run = (script: string, args: string[], env = {}) =>
    spawnSync(process.execPath, [`scripts/${script}.mjs`, ...args], {
      encoding: "utf8",
      env: { ...process.env, CONNECTION_KEY: key.toString("base64"), ...env },
    });
  try {
    await writeFile(join(root, "metadata.json"), source);
    const target = join(root, "converted");
    const wrong = run("metadata", ["migrate-sqlite", root, target], {
      CONNECTION_KEY: Buffer.alloc(32, 9).toString("base64"),
    });
    assert.equal(wrong.status, 1);
    assert.equal(
      JSON.parse(wrong.stderr).error.code,
      "CREDENTIAL_VERIFICATION_FAILED",
    );
    const migrated = run("metadata", ["migrate-sqlite", root, target]);
    assert.equal(migrated.status, 0, migrated.stderr);
    assert.equal(JSON.parse(migrated.stdout).backend, "sqlite");
    assert.equal(await readFile(join(root, "metadata.json"), "utf8"), source);
    const store = await openConfiguredMetadataStore(target, "auto");
    try {
      assert.deepEqual(store.state, state);
      const locked = run("metadata", ["inspect", target]);
      assert.equal(JSON.parse(locked.stderr).error.code, "SOURCE_UNAVAILABLE");
      const backup = run("backup", [
        "create",
        target,
        join(root, "backup.json"),
      ]);
      assert.equal(backup.status, 0, backup.stderr);
    } finally {
      store.close();
    }
    const restored = run("backup", [
      "restore",
      join(root, "backup.json"),
      join(root, "restored"),
    ]);
    assert.equal(restored.status, 0, restored.stderr);
    const report = JSON.parse(restored.stdout);
    assert.equal(report.discardedEmbedSessions, 0);
    assert.equal(report.disabledServiceCredentials, 0);
    assert.deepEqual(await readMetadataSnapshot(join(root, "restored")), state);
    const inspected = run("metadata", ["inspect", target, "--verify-key"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    const rotated = run(
      "rotate-connection-key",
      [target, join(root, "rotated")],
      {
        OLD_CONNECTION_KEY: key.toString("base64"),
        NEW_CONNECTION_KEY: Buffer.alloc(32, 5).toString("base64"),
      },
    );
    assert.equal(rotated.status, 0, rotated.stderr);
    assert.notEqual(
      (await readMetadataSnapshot(join(root, "rotated"))).connections[0].secret,
      state.connections[0].secret,
    );
    await assert.rejects(
      openConfiguredMetadataStore(target, "json"),
      /SQLite metadata exists/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("HTTP service creates encrypted metadata in SQLite and reads it after restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-sqlite-http-"));
  const admin = "synthetic-admin-token-for-sqlite-tests";
  const config = {
    dataDir: dir,
    metadataBackend: "sqlite" as const,
    adminToken: admin,
    tokenSecret: "synthetic-signing-secret-for-sqlite-tests",
    connectionKey: Buffer.alloc(32, 3).toString("base64"),
    port: 0,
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
  try {
    let url = await start();
    const headers = {
      Authorization: `Bearer ${admin}`,
      "Content-Type": "application/json",
    };
    const result = await fetch(url + "/api/connections", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Sample",
        connectionString:
          "postgresql://example:synthetic@127.0.0.1:5432/example",
      }),
    });
    assert.equal(result.status, 201);
    const saved = await result.json();
    await stop();
    server = await createServer({ ...config, metadataBackend: "auto" });
    url = await start();
    const read = await fetch(url + "/api/connections", { headers });
    assert.deepEqual(await read.json(), [saved]);
    assert.equal(
      (await readFile(join(dir, "metadata.sqlite"))).includes(
        Buffer.from("postgresql://"),
      ),
      false,
    );
  } finally {
    if (server.listening) await stop();
    await rm(dir, { recursive: true, force: true });
  }
});
