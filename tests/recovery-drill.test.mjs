import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, stat } from "node:fs/promises";
import Database from "better-sqlite3";
import { createClient } from "@flash_board/client";
import { createServer } from "../apps/server/dist/index.js";
import { readMetadataSnapshot } from "../apps/server/dist/metadata-snapshot.js";
import { releaseFixture } from "./project-release-fixture.mjs";

const run = promisify(execFile);
const secret = () => randomBytes(32).toString("hex");
for (const backend of ["json", "sqlite"])
  test(
    "G11: offline recovery, reauthorization and release rollback with " +
      backend,
    { skip: !process.env.SQL_PYTHON, timeout: 600000 },
    async (t) => {
      const f = await releaseFixture(backend);
      t.after(f.dispose);
      const id = f.boards[0].id;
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
        ["alpha", "beta"].map((tenant) =>
          f.admin.createEmbed(id, tenantPolicy(tenant)),
        ),
      );
      const backup = join(f.dir, "backup.json"),
        target = join(f.dir, "recovered"),
        copy = join(f.dir, "portable");
      const cmd = (script, args, key = f.connectionKey) =>
        run(
          process.execPath,
          [resolve("scripts/" + script + ".mjs"), ...args],
          { env: { PATH: process.env.PATH, CONNECTION_KEY: key } },
        );
      const create = () => cmd("backup", ["create", f.dataDir, backup]);
      const restore = (key, path = backup, dest = copy) =>
        cmd("backup", ["restore", path, dest], key);
      const denied = (code) => (e) => JSON.parse(e.stderr).error.code === code;
      await assert.rejects(
        cmd("metadata", ["inspect", f.dataDir, "--verify-key"]),
        denied("SOURCE_UNAVAILABLE"),
      );
      await f.close();
      const before = await readMetadataSnapshot(f.dataDir);
      await create();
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
      const { serviceCredentials: originalGrants, ...originalState } = before;
      const { serviceCredentials: grants, ...recoveredState } = saved;
      assert.deepEqual(recoveredState, originalState);
      assert.equal(grants.length, originalGrants.length);
      assert.ok(grants.every((c) => c.revokedAt));
      const adminToken = secret();
      const server = await createServer({
        dataDir,
        metadataBackend: backend,
        adminToken,
        tokenSecret: secret(),
        previousTokenSecrets: [],
        connectionKey: f.connectionKey,
        port: 0,
      });
      try {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const baseUrl = "http://127.0.0.1:" + server.address().port;
        const admin = createClient({ baseUrl, token: adminToken });
        const query = (session) =>
          createClient({
            baseUrl,
            token: session.token,
            fetch: (url, init) =>
              fetch(url, {
                ...init,
                headers: {
                  ...Object.fromEntries(new Headers(init.headers)),
                  Origin: f.baseUrl,
                },
              }),
          })
            .queryChart(id, "total")
            .then((r) => Number(r.rows[0].revenue));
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
        const authorized = new Set(["alpha"]);
        const issue = (tenant) => {
          if (!authorized.has(tenant))
            throw new Error("Membership not approved");
          return admin.createEmbed(id, tenantPolicy(tenant));
        };
        assert.throws(() => issue("beta"), /not approved/);
        authorized.add("beta");
        const tenants = ["alpha", "beta"];
        const current = await Promise.all(tenants.map(issue));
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
              .prepare(
                "SELECT SUM(amount) AS value FROM sales WHERE tenant = ?",
              )
              .get(tenant).value,
        );
        db.close();
        const actual = await Promise.all(current.map(query));
        assert.deepEqual(actual, reference);
        const elapsedMs = Math.ceil(performance.now() - start);
        assert.ok(elapsedMs <= 600000);
        const applied = await admin.getRelease(release.releaseId);
        await admin.rollbackRelease(applied.id, {
          expectedVersion: applied.version,
          validation: { [f.ds.id]: { identity: { tenant: "alpha" } } },
        });
        for (const session of current) await assert.rejects(query(session));
        assert.deepEqual(
          await Promise.all(
            tenants.map(async (tenant) => query(await issue(tenant))),
          ),
          baseline,
        );
        assert.deepEqual(await readMetadataSnapshot(f.dataDir), before);
        console.log(
          "G11 recovery evidence",
          JSON.stringify({
            backend,
            elapsedMs,
            actual,
            baseline,
            oldSessionsRejected: old.length,
            disabledGrants: grants.length,
          }),
        );
      } finally {
        server.closeAllConnections();
        await new Promise((r) => server.close(r));
      }
    },
  );
