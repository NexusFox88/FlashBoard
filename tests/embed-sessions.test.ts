import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { createClient, ApiError } from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { embedSignature } from "../apps/server/src/embed-signing.js";

for (const metadataBackend of ["json", "sqlite"] as const)
  test(`${metadataBackend}: scoped session revocation persists, propagates issuer revocation, rotates and recovers`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-embed-sessions-"));
    const config = {
      dataDir: join(dir, "state"),
      metadataBackend,
      port: 0,
      adminToken: "embed-session-test-admin-token-32",
      tokenSecret: "embed-session-test-signing-key-32",
      connectionKey: Buffer.alloc(32, 6).toString("base64"),
    };
    let server: Awaited<ReturnType<typeof createServer>>;
    let baseUrl = "";
    const start = async (overrides = {}) => {
      const settings = { ...config, ...overrides };
      server = await createServer(settings);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      return createClient({ baseUrl, token: settings.adminToken });
    };
    const stop = () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      });
    const origin = "https://renderer.example";
    const viewer = (token: string) =>
      createClient({
        baseUrl,
        token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: { ...init?.headers, Origin: origin },
          }),
      });
    const denied = (e: unknown) =>
      e instanceof ApiError && [401, 403].includes(e.status);
    try {
      let admin = await start();
      const file = join(dir, "sales.db"),
        db = new Database(file);
      db.exec(
        "CREATE TABLE sales (amount INT, tenant TEXT); INSERT INTO sales VALUES (7,'a'),(99,'b')",
      );
      db.close();
      const c = await admin.createConnection({
        name: "Sales",
        connectionString: `sqlite://${file}`,
      });
      const d = await admin.createDataset({
        name: "Sales",
        connectionId: c.id,
        schema: "main",
        table: "sales",
        columns: ["amount", "tenant"],
      });
      const dashboard = await admin.createDashboard({
        title: "Sales",
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric",
            query: {
              datasetId: d.id,
              metrics: [{ field: "amount", op: "sum", as: "total" }],
            },
          },
        ],
      });
      const policy = {
        allowedOrigins: [origin],
        rowFilters: [{ field: "tenant", op: "eq" as const, value: "a" }],
        accessKey: "private-login-a",
      };
      const one = await admin.createEmbed(dashboard.id, policy);
      const renewed = await admin.createEmbed(dashboard.id, policy);
      const targetFile = join(dir, "revoke.json");
      await writeFile(
        targetFile,
        JSON.stringify({ accessKey: "unknown-login" }),
      );
      const cli = JSON.parse(
        (
          await promisify(execFile)(
            process.execPath,
            [
              "packages/cli/dist/index.js",
              "dashboard",
              "revoke-session",
              dashboard.id,
              targetFile,
            ],
            {
              env: {
                ...process.env,
                FLASHBOARD_URL: baseUrl,
                FLASHBOARD_ADMIN_TOKEN: config.adminToken,
              },
            },
          )
        ).stdout,
      );
      assert.equal(cli.revoked, 0);
      const other = await admin.createEmbed(dashboard.id, {
        ...policy,
        accessKey: "private-login-b",
      });
      const query = (token: string) =>
        viewer(token).queryChart(dashboard.id, "total");
      assert.equal((await query(one.token)).rows[0].total, 7);
      assert.equal(
        (
          await admin.revokeEmbedSessions(dashboard.id, {
            sessionId: one.sessionId!,
          })
        ).revoked,
        1,
      );
      await assert.rejects(query(one.token), denied);
      assert.equal((await query(renewed.token)).rows[0].total, 7);
      assert.equal(
        (
          await admin.revokeEmbedSessions(dashboard.id, {
            accessKey: policy.accessKey,
          })
        ).revoked,
        1,
      );
      assert.equal(
        (
          await admin.revokeEmbedSessions(dashboard.id, {
            accessKey: policy.accessKey,
          })
        ).revoked,
        0,
      );
      await assert.rejects(query(renewed.token), denied);
      await assert.rejects(
        viewer(other.token).revokeEmbedSessions(dashboard.id, {
          sessionId: other.sessionId!,
        }),
        denied,
      );
      const issuer = await admin.createServiceCredential({
        name: "Host",
        scopes: ["embeds:write"],
        connectionIds: [c.id],
        expiresIn: 60,
      });
      const host = createClient({ baseUrl, token: issuer.token });
      const child = await host.createEmbed(dashboard.id, {
        ...policy,
        expiresIn: 3600,
      });
      assert.ok(
        Date.parse(child.expiresAt) <= Date.parse(issuer.credential.expiresAt),
      );
      assert.equal((await query(child.token)).rows[0].total, 7);
      await admin.revokeServiceCredential(issuer.credential.id);
      await assert.rejects(query(child.token), denied);
      const snapshot = await readMetadataSnapshot(config.dataDir);
      assert.doesNotMatch(
        JSON.stringify(snapshot.embedSessions),
        /private-login|tenant|token|rowFilters/,
      );
      assert.throws(() => parseMetadata({ ...snapshot, schemaVersion: 25 }));
      await stop();
      admin = await start();
      await assert.rejects(query(one.token), denied);
      await assert.rejects(query(child.token), denied);
      assert.equal((await query(other.token)).rows[0].total, 7);
      // Legacy capabilities retain the documented expiry/revision boundary.
      const claims = JSON.parse(
        Buffer.from(other.token.split(".")[0], "base64url").toString(),
      );
      delete claims.sessionId;
      const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
      const legacy =
        payload + "." + embedSignature(payload, config.tokenSecret);
      assert.equal((await query(legacy)).rows[0].total, 7);
      const newSecret = "rotated-embed-session-test-key-32";
      await stop();
      admin = await start({
        tokenSecret: newSecret,
        previousTokenSecrets: [
          {
            secret: config.tokenSecret,
            expiresAt: Math.floor(Date.now() / 1000) + 60,
          },
        ],
      });
      assert.equal((await query(other.token)).rows[0].total, 7);
      await assert.rejects(query(one.token), denied);
      await stop();
      // Snapshot an active viewer and host, then withdraw both grants at the source.
      admin = await start();
      const active = await admin.createServiceCredential({
        name: "Active host",
        scopes: ["embeds:write"],
        connectionIds: [c.id],
        expiresIn: 600,
      });
      const issue = (token: string) =>
        createClient({ baseUrl, token }).createEmbed(dashboard.id, policy);
      const hosted = await issue(active.token);
      assert.equal((await query(hosted.token)).rows[0].total, 7);
      await stop();
      const backup = join(dir, "backup.json");
      const portable = join(dir, "portable");
      const command = (
        name: string,
        args: string[],
        key = config.connectionKey,
      ) =>
        promisify(execFile)(
          process.execPath,
          [`scripts/${name}.mjs`, ...args],
          {
            env: { PATH: process.env.PATH, CONNECTION_KEY: key },
          },
        );
      await command("backup", ["create", config.dataDir, backup]);
      const saved = await readMetadataSnapshot(config.dataDir);
      admin = await start();
      await admin.revokeServiceCredential(active.credential.id);
      await admin.revokeEmbedSessions(dashboard.id, {
        sessionId: other.sessionId!,
      });
      await assert.rejects(query(other.token), denied);
      await assert.rejects(issue(active.token), denied);
      await stop();
      const revoked = await readMetadataSnapshot(config.dataDir);
      const report = JSON.parse(
        (await command("backup", ["restore", backup, portable])).stdout,
      );
      const recovery =
        metadataBackend === "sqlite" ? join(dir, "sqlite") : portable;
      if (metadataBackend === "sqlite")
        await command("metadata", ["migrate-sqlite", portable, recovery]);
      // Retain the old verifier only in this negative control.
      await start({
        dataDir: recovery,
        tokenSecret: newSecret,
        previousTokenSecrets: [
          {
            secret: config.tokenSecret,
            expiresAt: Math.floor(Date.now() / 1000) + 60,
          },
        ],
      });
      await assert.rejects(query(other.token), denied);
      await assert.rejects(query(hosted.token), denied);
      await assert.rejects(issue(active.token), denied);
      await stop();
      assert.equal(report.credentialsVerified, true);
      assert.equal(report.discardedEmbedSessions, saved.embedSessions!.length);
      assert.ok(report.discardedEmbedSessions >= 2);
      assert.equal(report.disabledServiceCredentials, 1);
      const cleaned = await readMetadataSnapshot(recovery);
      assert.deepEqual(cleaned.embedSessions, []);
      assert.ok(cleaned.serviceCredentials!.every((g) => g.revokedAt));
      assert.deepEqual(cleaned.dashboards, saved.dashboards);
      assert.deepEqual(await readMetadataSnapshot(config.dataDir), revoked);
      for (const [key, code] of [
        ["", "INVALID_KEY"],
        [
          Buffer.alloc(32, 7).toString("base64"),
          "CREDENTIAL_VERIFICATION_FAILED",
        ],
      ]) {
        const target = join(dir, code);
        await assert.rejects(
          command("backup", ["restore", backup, target], key),
          (e: any) => JSON.parse(e.stderr).error.code === code,
        );
        await assert.rejects(stat(target), { code: "ENOENT" });
      }
      admin = await start({
        dataDir: recovery,
        tokenSecret: newSecret,
        previousTokenSecrets: [],
        adminToken: "rotated-session-test-admin-token-32",
      });
      await assert.rejects(issue(config.adminToken), denied);
      await assert.rejects(issue(active.token), denied);
      await assert.rejects(query(other.token), denied);
      await assert.rejects(query(legacy), denied);
      const replacement = await admin.createServiceCredential({
        name: "Recovered host",
        scopes: ["embeds:write"],
        connectionIds: [c.id],
        expiresIn: 300,
      });
      const fresh = await issue(replacement.token);
      assert.equal((await query(fresh.token)).rows[0].total, 7);
      await admin.revokeEmbeds(dashboard.id);
      await assert.rejects(query(fresh.token), denied);
    } finally {
      if (server!?.listening) await stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
