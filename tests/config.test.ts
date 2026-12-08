import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, createServer } from "../apps/server/src/index.js";
const valid = () => ({
  adminToken: randomBytes(32).toString("hex"),
  tokenSecret: randomBytes(32).toString("hex"),
  connectionKey: randomBytes(32).toString("base64"),
  publicAppUrl: "http://localhost:4170",
  dataDir: "./data",
  port: 0,
});
test("startup accepts generated secrets, normalizes URLs and preserves proxy prefixes", () => {
  const config = valid();
  assert.equal(loadConfig(config).connectionKey, config.connectionKey);
  assert.equal(
    loadConfig({ ...config, publicAppUrl: "HTTPS://Example.COM:443/bi/" })
      .publicAppUrl,
    "https://example.com/bi",
  );
  assert.equal(
    loadConfig({ ...config, publicAppUrl: "https://example.com/" })
      .publicAppUrl,
    "https://example.com",
  );
  for (const connectionKey of [
    config.connectionKey + "!",
    config.connectionKey.slice(0, -1),
    " " + config.connectionKey,
    config.connectionKey + "\n",
    config.connectionKey.replace(/.$/, "A"),
  ])
    assert.throws(
      () => loadConfig({ ...config, connectionKey }),
      (e) =>
        /canonical base64/.test(String(e)) &&
        !String(e).includes(config.connectionKey),
    );
  for (const publicAppUrl of [
    "https://user:secret@example.com/",
    "https://example.com?secret=1",
    "https://example.com#secret",
    "https://example.com?",
    "https://example.com#",
    "javascript:secret",
    "http://exam\nple.com/",
    "not a URL",
    "https:\\example.com",
  ])
    assert.throws(
      () => loadConfig({ ...config, publicAppUrl }),
      (e) => /PUBLIC_APP_URL/.test(String(e)) && !String(e).includes("secret"),
    );
  for (const adminToken of [
    " ".repeat(32),
    "a".repeat(31),
    "a".repeat(32) + "\n",
    "a".repeat(4097),
  ])
    assert.throws(() => loadConfig({ ...config, adminToken }));
  for (const port of [-1, 1.5, 65536, NaN])
    assert.throws(() => loadConfig({ ...config, port }), /PORT/);
  assert.throws(() => loadConfig({ ...config, dataDir: "" }), /DATA_DIR/);
  assert.throws(
    () => loadConfig({ ...config, staticDir: "bad\0path" }),
    /STATIC_DIR/,
  );
});
test("invalid deployment configuration fails before creating metadata or acquiring its lease", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-config-"));
  try {
    const dataDir = join(dir, "new-store");
    await assert.rejects(
      createServer({
        ...valid(),
        dataDir,
        publicAppUrl: "https://private:credential@example.com",
      }),
      /PUBLIC_APP_URL/,
    );
    await assert.rejects(access(dataDir));
    const server = await createServer({ ...valid(), dataDir });
    await new Promise<void>((r) => server.close(() => r()));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
