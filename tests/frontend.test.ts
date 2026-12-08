import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../apps/server/src/index.js";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";

test("built frontend serves embed routes and assets without exposing secrets or crossing static root", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-static-"));
  const root = join(dir, "public");
  await mkdir(join(root, "assets"), { recursive: true });
  await writeFile(
    join(root, "index.html"),
    "<!doctype html><title>Flashboard</title>",
  );
  await writeFile(
    join(root, "assets", "app-123.js"),
    "export const ready=true;",
  );
  await writeFile(join(dir, "secret.js"), "SECRET");
  await writeFile(join(root, ".env"), "SECRET");
  await symlink(join(dir, "secret.js"), join(root, "assets", "escape.js"));
  const secret = randomBytes(32).toString("hex");
  const server = await createServer({
    adminToken: secret,
    tokenSecret: secret,
    connectionKey: randomBytes(32).toString("base64"),
    dataDir: join(dir, "data"),
    publicAppUrl: "http://localhost:4170",
    port: 0,
    staticDir: root,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    for (const path of ["/", "/embed/dashboard-id"]) {
      const response = await fetch(url + path);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Flashboard/);
      assert.equal(response.headers.get("cache-control"), "no-cache");
    }
    const asset = await fetch(url + "/assets/app-123.js");
    assert.match(asset.headers.get("content-type")!, /javascript/);
    assert.match(asset.headers.get("cache-control")!, /immutable/);
    const head = await fetch(url + "/assets/app-123.js", { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    for (const path of [
      "/.env",
      "/%2eenv",
      "/assets/escape.js",
      "/assets/missing.js",
      "/assets/%2e%2e%2fsecret.js",
      "/package.json",
      "/arbitrary",
      "/assets/bad%ZZ",
    ]) {
      const r = await fetch(url + path);
      assert.equal(r.status, 404, path);
      assert.ok(!(await r.text()).includes("SECRET"));
    }
    assert.equal((await fetch(url + "/", { method: "POST" })).status, 405);
    assert.deepEqual(await (await fetch(url + "/api/health")).json(), {
      status: "ok",
    });
    assert.equal((await fetch(url + "/api/dashboards")).status, 401);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
