import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "../apps/server/src/index.js";
import { acquireDirectoryLease } from "../apps/server/src/directory-lease.js";

test("directory lease excludes another process and fails closed after abrupt death", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-lease-"));
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { acquireDirectoryLease } from ${JSON.stringify(new URL("../apps/server/dist/directory-lease.js", import.meta.url).href)};
    acquireDirectoryLease(process.argv[1]);
    process.stdout.write('ready');
    setInterval(() => {}, 1000);
  `,
      dir,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  try {
    await once(child.stdout!, "data", { signal: AbortSignal.timeout(5000) });
    assert.throws(() => acquireDirectoryLease(dir), /locked/);
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
    assert.throws(() => acquireDirectoryLease(dir), /locked/);
    // Operator recovery after every writer has been stopped.
    await rm(join(dir, ".writer-lock"));
    const release = acquireDirectoryLease(dir);
    release();
    release();
    acquireDirectoryLease(dir)();
  } finally {
    child.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
});

test("server releases its lease on close and startup failures, and cannot reuse stale state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-lease-server-"));
  const config = {
    dataDir: dir,
    port: 0,
    publicAppUrl: "http://localhost:4170",
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
  };
  try {
    const server = await createServer(config);
    await assert.rejects(createServer(config), /locked/);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    await new Promise<void>((r) => server.close(() => r()));
    assert.throws(() => server.listen(0), /new server/);
    const next = await createServer(config);
    await new Promise<void>((r) => next.close(() => r()));
    await writeFile(join(dir, "metadata.json"), "corrupt");
    await assert.rejects(createServer(config), /Cannot load metadata/);
    acquireDirectoryLease(dir)();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an aborted request retains the lease until its adapter settles and cancels the dependent metadata write", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-lease-drain-"));
  const config = {
    dataDir: dir,
    port: 0,
    publicAppUrl: "http://localhost:4170",
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
  };
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>((r) => {
    enter = r;
  });
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const executor = {
    validateConnection() {},
    validateQuery() {},
    async test() {},
    async catalog() {
      enter();
      await gate;
      return {
        tables: [
          {
            schema: "public",
            name: "events",
            columns: [{ name: "id", type: "integer" }],
          },
        ],
      };
    },
    async execute() {
      return { columns: [], rows: [], rowCount: 0, truncated: false };
    },
  };
  const server = await createServer(config, { executor });
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
    const headers = {
      Authorization: `Bearer ${config.adminToken}`,
      "Content-Type": "application/json",
    };
    const conn = await (
      await fetch(base + "/api/connections", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Source",
          connectionString: "service://test",
        }),
      })
    ).json();
    const abort = new AbortController();
    const request = fetch(base + "/api/datasets", {
      method: "POST",
      headers,
      signal: abort.signal,
      body: JSON.stringify({
        name: "Events",
        connectionId: conn.id,
        schema: "public",
        table: "events",
        columns: ["id"],
      }),
    });
    const rejected = assert.rejects(request);
    await entered;
    abort.abort();
    await rejected;
    await new Promise<void>((r) => server.close(() => r()));
    await assert.rejects(createServer(config), /locked/);
    release();
    // Cancellation must settle the adapter and handler before releasing ownership.
    let next: Awaited<ReturnType<typeof createServer>> | undefined;
    for (let i = 0; i < 100 && !next; i++) {
      await new Promise((r) => setTimeout(r, 10));
      try {
        next = await createServer(config);
      } catch (error) {
        if (!String(error).includes("locked")) throw error;
      }
    }
    assert.ok(next);
    await new Promise<void>((r) => next!.close(() => r()));
    const { readFile } = await import("node:fs/promises");
    assert.equal(
      JSON.parse(await readFile(join(dir, "metadata.json"), "utf8")).datasets
        .length,
      0,
    );
  } finally {
    release();
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("compiled executable drains on SIGTERM and releases directory ownership", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-shutdown-"));
  const child = spawn(
    process.execPath,
    [new URL("../apps/server/dist/index.js", import.meta.url).pathname],
    {
      env: {
        ...process.env,
        DATA_DIR: dir,
        PORT: "0",
        STATIC_DIR: "",
        ADMIN_TOKEN: randomBytes(32).toString("hex"),
        TOKEN_SECRET: randomBytes(32).toString("hex"),
        CONNECTION_KEY: randomBytes(32).toString("base64"),
        PUBLIC_APP_URL: "http://localhost:4170",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  try {
    await once(child.stdout!, "data", { signal: AbortSignal.timeout(5000) });
    assert.throws(() => acquireDirectoryLease(dir), /locked/);
    const exited = once(child, "exit", { signal: AbortSignal.timeout(5000) });
    child.kill("SIGTERM");
    const [code, signal] = await exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    acquireDirectoryLease(dir)();
  } finally {
    child.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
});
