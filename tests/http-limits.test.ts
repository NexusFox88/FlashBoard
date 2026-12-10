import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { connect, type AddressInfo } from "node:net";
import { createServer, loadConfig } from "../apps/server/src/index.js";
import { createClient } from "@flash_board/client";

const secrets = () => ({
  adminToken: randomBytes(32).toString("hex"),
  tokenSecret: randomBytes(32).toString("hex"),
  connectionKey: randomBytes(32).toString("base64"),
});
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
async function wire(port: number, request: string, waitForClose = true) {
  const socket = connect(port, "127.0.0.1");
  let text = "";
  const received = new Promise<string>((resolve, reject) => {
    socket.on("data", (chunk) => {
      text += chunk.toString();
      if (!waitForClose && text.includes("\r\n\r\n")) resolve(text);
    });
    socket.once("close", () => resolve(text));
    socket.once("error", reject);
    socket.setTimeout(3000, () =>
      socket.destroy(new Error("Test socket timed out")),
    );
  });
  await new Promise<void>((resolve) => socket.once("connect", resolve));
  socket.write(request);
  return { socket, received };
}

test("HTTP admission retains aborted database work, rejects excess requests without queueing, then recovers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-http-"));
  const config = { ...secrets(), dataDir: dir, maxHttpRequests: 1 };
  const entered = deferred(),
    finish = deferred();
  const server = await createServer(config, {
    executor: {
      validateConnection() {},
      validateQuery() {},
      async test() {
        entered.resolve();
        await finish.promise;
      },
      async catalog() {
        return { tables: [] };
      },
      async execute() {
        throw new Error("unused");
      },
    },
  });
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const client = createClient({ baseUrl: base, token: config.adminToken });
    const connection = await client.createConnection({
      name: "Fixture",
      connectionString: "fixture://secret",
    });
    const req = await wire(
      port,
      `POST /api/connections/${connection.id}/test HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${config.adminToken}\r\nContent-Length: 0\r\n\r\n`,
    );
    await entered.promise;
    req.socket.destroy();
    await req.received;
    const busy = await fetch(base + "/api/health");
    assert.equal(busy.status, 429);
    assert.equal(busy.headers.get("retry-after"), "1");
    assert.equal((await busy.json()).error.code, "SERVER_BUSY");
    finish.resolve();
    // Observe recovery rather than assuming a particular microtask ordering.
    let recovered = false;
    for (let i = 0; i < 20; i++) {
      const health = await fetch(base + "/api/health");
      if (health.ok) {
        recovered = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.ok(recovered);
    assert.equal((await client.listConnections()).length, 1);
  } finally {
    finish.resolve();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("slow and oversized uploads close promptly, release HTTP slots and preserve metadata", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-upload-"));
  const config = {
    ...secrets(),
    dataDir: dir,
    maxHttpRequests: 1,
    bodyTimeoutMs: 500,
  };
  const server = await createServer(config);
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const prefix = `POST /api/connections HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${config.adminToken}\r\n`;
    const slow = await wire(port, prefix + "Content-Length: 100\r\n\r\n{");
    const response = await slow.received;
    assert.match(response, /HTTP\/1.1 408/);
    assert.match(response, /BODY_TIMEOUT/);
    assert.match(response, /Connection: close/i);
    const oversized = await wire(
      port,
      prefix + "Content-Length: 1048577\r\n\r\n",
    );
    assert.match(await oversized.received, /BODY_TOO_LARGE/);
    const chunked = await wire(
      port,
      prefix +
        "Transfer-Encoding: chunked\r\n\r\n100001\r\n" +
        "x".repeat(1048577) +
        "\r\n0\r\n\r\n",
    );
    assert.match(await chunked.received, /BODY_TOO_LARGE/);
    const aborted = await wire(port, prefix + "Content-Length: 100\r\n\r\n{");
    aborted.socket.destroy();
    await aborted.received;
    await new Promise((r) => setTimeout(r, 20));
    const client = createClient({
      baseUrl: `http://127.0.0.1:${port}`,
      token: config.adminToken,
    });
    assert.deepEqual(await client.listConnections(), []);
    const invalid = await wire(
      port,
      prefix + "Content-Length: 1\r\nConnection: close\r\n\r\n{",
    );
    assert.match(await invalid.received, /INVALID_JSON/);
    assert.deepEqual(await client.listConnections(), []);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("HTTP budget configuration is bounded and never echoes invalid settings", () => {
  const config = secrets();
  assert.equal(loadConfig(config).maxHttpRequests, 64);
  assert.equal(loadConfig(config).maxHttpConnections, 256);
  assert.equal(loadConfig(config).bodyTimeoutMs, 5000);
  for (const [key, values] of Object.entries({
    maxHttpRequests: [0, 1001, 1.5],
    maxHttpConnections: [0, 10001, NaN],
    bodyTimeoutMs: [49, 15001, Infinity],
  }))
    for (const value of values)
      assert.throws(() => loadConfig({ ...config, [key]: value }));
});

test("connection budget also bounds sockets that have not sent HTTP headers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-sockets-"));
  const server = await createServer({
    ...secrets(),
    dataDir: dir,
    maxHttpConnections: 1,
  });
  let socket: ReturnType<typeof connect> | undefined;
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const accepted = new Promise<void>((r) =>
      server.once("connection", () => r()),
    );
    socket = connect(port, "127.0.0.1");
    await accepted;
    const dropped = connect(port, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      dropped.once("close", () => resolve());
      dropped.once("error", (e: NodeJS.ErrnoException) => {
        if (e.code !== "ECONNRESET") reject(e);
      });
      dropped.setTimeout(2000, () =>
        dropped.destroy(new Error("Excess socket was not rejected")),
      );
    });
    const released = new Promise<void>((r) => socket!.once("close", () => r()));
    socket.destroy();
    await released;
    // Wait for the server-side socket to be removed, not only the client event.
    for (let i = 0; i < 50; i++) {
      const count = await new Promise<number>((resolve, reject) =>
        server.getConnections((err, n) => (err ? reject(err) : resolve(n))),
      );
      if (count === 0) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(
      (await fetch(`http://127.0.0.1:${port}/api/health`)).status,
      200,
    );
  } finally {
    socket?.destroy();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
