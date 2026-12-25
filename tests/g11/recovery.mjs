import { createAuthenticatedSessionHandler } from "../../packages/cli/templates/authenticated-session.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer as createHost } from "node:http";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, stat } from "node:fs/promises";
import Database from "better-sqlite3";
import { createClient } from "@flash_board/client";
import { createServer } from "../../apps/server/dist/index.js";
import { readMetadataSnapshot } from "../../apps/server/dist/metadata-snapshot.js";
import { releaseFixture } from "../project-release-fixture.mjs";

const run = promisify(execFile);
const secret = () => randomBytes(32).toString("hex");

export async function exerciseRecovery(backend, verifyFrame) {
  const f = await releaseFixture(backend);
  try {
    const id = f.boards[0].id;
    const tenants = ["alpha", "beta"];
    const logins = new Map([
      ["login-a", "a"],
      ["login-b", "b"],
    ]);
    const memberships = new Map([
      ["a", "alpha"],
      ["b", "beta"],
    ]);
    const tenantPolicy = (tenant) => ({
      ...f.policy,
      rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
      identity: { [f.ds.id]: { tenant } },
    });
    const preview = await f.preview();
    const release = await f.cli(f.publisher.token, [
      "apply",
      "test",
      "review.json",
      preview.sha256,
    ]);
    const old = await Promise.all(
      tenants.map((tenant) => f.admin.createEmbed(id, tenantPolicy(tenant))),
    );
    const backup = join(f.dir, "backup.json"),
      target = join(f.dir, "recovered"),
      copy = join(f.dir, "portable");
    const cmd = (script, args, key = f.connectionKey) =>
      run(process.execPath, [resolve("scripts/" + script + ".mjs"), ...args], {
        env: { PATH: process.env.PATH, CONNECTION_KEY: key },
      });
    const create = () => cmd("backup", ["create", f.dataDir, backup]);
    const restore = (key, path = backup, dest = copy) =>
      cmd("backup", ["restore", path, dest], key);
    const denied = (code) => (e) => JSON.parse(e.stderr).error.code === code;
    await assert.rejects(
      cmd("metadata", ["inspect", f.dataDir, "--verify-key"]),
      denied("SOURCE_UNAVAILABLE"),
    );
    const stopRequested = performance.now();
    await f.close();
    const before = await readMetadataSnapshot(f.dataDir);
    await create();
    // Current host membership can diverge from the frozen metadata.
    memberships.delete("b");
    await assert.rejects(restore(""), denied("INVALID_KEY"));
    await assert.rejects(
      restore(randomBytes(32).toString("base64")),
      denied("CREDENTIAL_VERIFICATION_FAILED"),
    );
    const damaged = join(f.dir, "damaged");
    const bad = JSON.parse(await readFile(backup, "utf8"));
    bad.metadata += " ";
    await writeFile(damaged, JSON.stringify(bad));
    await assert.rejects(
      restore(f.connectionKey, damaged),
      denied("BACKUP_FAILED"),
    );
    await assert.rejects(stat(copy), { code: "ENOENT" });
    const start = performance.now();
    const report = JSON.parse((await restore()).stdout);
    assert.equal(report.credentialsVerified, true);
    assert.equal(
      report.disabledServiceCredentials,
      before.serviceCredentials.length,
    );
    if (backend === "sqlite")
      await cmd("metadata", ["migrate-sqlite", copy, target]);
    const dataDir = backend === "sqlite" ? target : copy;
    const saved = await readMetadataSnapshot(dataDir);
    const {
      serviceCredentials: originalGrants,
      embedSessions: oldSessions,
      ...originalState
    } = before;
    const {
      serviceCredentials: grants,
      embedSessions,
      ...recoveredState
    } = saved;
    assert.equal(report.discardedEmbedSessions, old.length);
    assert.equal(oldSessions.length, old.length);
    assert.deepEqual(embedSessions, []);
    assert.deepEqual(recoveredState, originalState);
    assert.equal(grants.length, originalGrants.length);
    assert.ok(grants.every((c) => c.revokedAt));
    const adminToken = secret();
    const host = createHost();
    const server = await createServer({
      dataDir,
      metadataBackend: backend,
      adminToken,
      tokenSecret: secret(),
      previousTokenSecrets: [],
      connectionKey: f.connectionKey,
      publicAppUrl: f.baseUrl,
      staticDir: resolve("apps/playground/dist"),
      port: 0,
    });
    try {
      server.listen(Number(new URL(f.baseUrl).port), "127.0.0.1");
      await once(server, "listening");
      const baseUrl = "http://127.0.0.1:" + server.address().port;
      const admin = createClient({ baseUrl, token: adminToken });
      const query = (session) =>
        f
          .viewer(session.token)
          .queryChart(id, "total")
          .then((r) => Number(r.rows[0].revenue));
      await assert.rejects(f.admin.listReleases(), { status: 403 });
      await assert.rejects(
        restore(f.connectionKey, backup, dataDir),
        denied("TARGET_EXISTS"),
      );
      for (const session of old)
        await assert.rejects(
          query(session),
          (e) => e.status === 401 || e.status === 403,
        );
      for (const credential of [f.publisher, f.editor, f.secondary])
        await assert.rejects(
          createClient({ baseUrl, token: credential.token }).listReleases(),
          { status: 401 },
        );
      const grant = await admin.createServiceCredential({
        name: "Recovered host",
        scopes: ["embeds:write"],
        connectionIds: [f.conn.id],
        expiresIn: 300,
      });
      const issuer = createClient({ baseUrl, token: grant.token });
      let issued = 0;
      host.listen(0, "127.0.0.1");
      await once(host, "listening");
      const hostOrigin = "http://127.0.0.1:" + host.address().port;
      const handler = createAuthenticatedSessionHandler({
        hostOrigin,
        authenticate: (request) => {
          const cookie = request.headers.get("cookie") ?? "";
          return cookie.startsWith("session=")
            ? logins.get(cookie.slice(8))
            : null;
        },
        authorize: (user) =>
          memberships.has(user)
            ? { dashboardId: id, ...tenantPolicy(memberships.get(user)) }
            : null,
        issue: ({ dashboardId, ...scope }) => {
          issued++;
          return issuer.createEmbed(dashboardId, {
            ...scope,
            allowedOrigins: [baseUrl],
            expiresIn: 240,
          });
        },
      });
      host.on("request", async (req, res) => {
        if (req.url === "/app" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "text/html" });
          return res.end("<main></main>");
        }
        if (req.url !== "/session" || req.method !== "POST") {
          res.writeHead(404);
          return res.end();
        }
        const result = await handler(
          new Request(hostOrigin + "/session", {
            method: "POST",
            headers: {
              Origin: req.headers.origin ?? "",
              Cookie: req.headers.cookie ?? "",
            },
          }),
        );
        res.writeHead(result.status, Object.fromEntries(result.headers));
        res.end(await result.text());
      });
      const request = (login) =>
        fetch(hostOrigin + "/session", {
          method: "POST",
          headers: { Origin: hostOrigin, Cookie: "session=" + login },
        });
      assert.equal((await request("logged-out")).status, 401);
      assert.equal((await request("login-b")).status, 403);
      assert.equal(issued, 0);
      const issue = async (cookie) => {
        const response = await request(cookie);
        assert.equal(response.status, 200);
        const { url } = await response.json();
        const token = new URLSearchParams(new URL(url).hash.slice(1)).get(
          "token",
        );
        assert.ok(token);
        return { login: cookie, token };
      };
      const a = await issue("login-a");
      memberships.set("b", "beta");
      const current = [a, await issue("login-b")];
      const verify = async (sessions, reference) => {
        const values = await Promise.all(sessions.map(query));
        assert.deepEqual(values, reference);
        if (verifyFrame)
          for (const [index, session] of sessions.entries())
            await verifyFrame(hostOrigin, session.login, reference[index]);
        return values;
      };
      const db = new Database(join(f.dir, "sales.db"), { readonly: true });
      const reference = tenants.map(
        (tenant) =>
          db
            .prepare(
              "SELECT MAX(amount) * 2 AS value FROM sales WHERE tenant = ?",
            )
            .get(tenant).value,
      );
      const baseline = tenants.map(
        (tenant) =>
          db
            .prepare("SELECT SUM(amount) AS value FROM sales WHERE tenant = ?")
            .get(tenant).value,
      );
      db.close();
      const actual = await verify(current, reference);
      const elapsedMs = Math.ceil(performance.now() - start);
      assert.ok(elapsedMs <= 600000);
      const applied = await admin.getRelease(release.releaseId);
      await admin.rollbackRelease(applied.id, {
        expectedVersion: applied.version,
        validation: { [f.ds.id]: { identity: { tenant: "alpha" } } },
      });
      for (const session of current)
        await assert.rejects(query(session), { status: 403 });
      await verify(await Promise.all([...logins.keys()].map(issue)), baseline);
      assert.deepEqual(await readMetadataSnapshot(f.dataDir), before);
      console.log(
        "G11 recovery evidence",
        JSON.stringify({
          backend,
          elapsedMs,
          downtimeMs: Math.ceil(start - stopRequested) + elapsedMs,
          actual,
          baseline,
          iframeVerified: !!verifyFrame,
          discardedEmbedSessions: report.discardedEmbedSessions,
          staleMembershipDenied: true,
          oldSessionsRejected: old.length,
          disabledGrants: report.disabledServiceCredentials,
        }),
      );
    } finally {
      if (host.listening) {
        host.closeAllConnections();
        await new Promise((r) => host.close(r));
      }
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  } finally {
    await f.dispose();
  }
}
