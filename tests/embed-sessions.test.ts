import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
      server = await createServer({ ...config, ...overrides });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      return createClient({ baseUrl, token: config.adminToken });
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
      // Portable backup recovery in a new directory + a fresh signing key, without overlap.
      const recovery = join(dir, "recovered");
      await import("node:fs/promises").then((fs) => fs.mkdir(recovery));
      await writeFile(
        join(recovery, "metadata.json"),
        JSON.stringify(snapshot),
      );
      admin = await start({
        dataDir: recovery,
        metadataBackend: "json",
        tokenSecret: newSecret,
      });
      await assert.rejects(query(other.token), denied);
      await assert.rejects(query(legacy), denied);
      const fresh = await admin.createEmbed(dashboard.id, policy);
      assert.equal((await query(fresh.token)).rows[0].total, 7);
      await admin.revokeEmbeds(dashboard.id);
      await assert.rejects(query(fresh.token), denied);
    } finally {
      if (server!?.listening) await stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
