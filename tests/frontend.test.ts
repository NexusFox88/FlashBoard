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
  await writeFile(
    join(root, "favicon.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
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
      assert.equal(
        response.headers.get("content-security-policy"),
        path === "/" ? "frame-ancestors 'none'" : null,
      );
    }
    const favicon = await fetch(url + "/favicon.svg");
    assert.equal(favicon.status, 200);
    assert.equal(favicon.headers.get("content-type"), "image/svg+xml");
    assert.equal(favicon.headers.get("cache-control"), "no-cache");
    assert.match(await favicon.text(), /<svg/);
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

test("embed parent policy is deployment-owned, normalized and present on GET/HEAD pages only", async () => {
  const { parseEmbedParents } = await import(
    "../apps/server/src/frame-policy.js"
  );
  assert.deepEqual(
    parseEmbedParents('["https://EXAMPLE.com:443/","https://example.com"]'),
    ["https://example.com"],
  );
  for (const bad of [
    '["*"]',
    '["http://[::1]:3000"]',
    Array.from(
      { length: 30 },
      (_, i) => "https://" + "x".repeat(150) + i + ".example",
    ),
    '["https://*.example.com"]',
    '["https://example.com/path"]',
    '["https://user:secret@example.com"]',
    '["https://example.com?x=y"]',
    '["https://example.com#x"]',
    '["https://example.com;default-src *"]',
    '["https://example.com\\r\\nX-Injected: yes"]',
    '"https://example.com"',
    "null",
    "{}",
    Array(51).fill("https://example.com"),
  ]) {
    assert.throws(
      () => parseEmbedParents(bad),
      (e) =>
        !String(e).includes("secret") && /EMBED_PARENT_ORIGINS/.test(String(e)),
    );
  }
  for (const parents of [
    [],
    ["https://host.example", "http://localhost:3000"],
  ]) {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-parents-"));
    await writeFile(
      join(dir, "index.html"),
      "<!doctype html><title>Policy</title>",
    );
    const server = await createServer({
      adminToken: "a".repeat(32),
      tokenSecret: "b".repeat(32),
      connectionKey: randomBytes(32).toString("base64"),
      dataDir: join(dir, "data"),
      staticDir: dir,
      embedParentOrigins: parents,
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const method of ["GET", "HEAD"]) {
        for (const path of [
          "/embed/dashboard",
          "/embed/dashboard/",
          "/%65mbed/dashboard",
        ]) {
          const response = await fetch(url + path, {
            method,
            headers: {
              Origin: "https://attacker.example",
              Referer: "https://attacker.example",
            },
          });
          assert.equal(response.status, 200);
          assert.equal(
            response.headers.get("content-security-policy"),
            `frame-ancestors ${parents.length ? parents.join(" ") : "'none'"}`,
          );
          assert.equal(response.headers.get("x-frame-options"), null);
        }
      }
      assert.equal(
        (await fetch(url + "/")).headers.get("content-security-policy"),
        "frame-ancestors 'none'",
      );
      assert.equal(
        (await fetch(url + "/api/health")).headers.get(
          "content-security-policy",
        ),
        null,
      );
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  }
});
