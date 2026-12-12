import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createClient, ApiError } from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import { embedSignature } from "../apps/server/src/embed-signing.js";

test(
  "real PostgreSQL sessions survive bounded signing cutover without losing scope or revocation",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-signing-"));
    const config = {
      dataDir: dir,
      port: 0,
      adminToken: randomBytes(32).toString("hex"),
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      publicAppUrl: "http://localhost:4173",
    };
    let server = await createServer(config);
    const listen = async () => {
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    };
    const close = () => new Promise<void>((r) => server.close(() => r()));
    let baseUrl = await listen();
    let admin = createClient({ baseUrl, token: config.adminToken });
    const viewer = (token: string, origin = config.publicAppUrl) =>
      createClient({
        baseUrl,
        token,
        fetch: (url, init) => {
          const headers = new Headers(init?.headers);
          headers.set("Origin", origin);
          return fetch(url, { ...init, headers });
        },
      });
    const errorCode = (code: string) => (e: unknown) =>
      e instanceof ApiError && e.code === code;
    try {
      const connection = await admin.createConnection({
        name: "Fixture",
        connectionString: process.env.TEST_DATABASE_URL!,
      });
      const dataset = await admin.createDataset({
        name: "Sales",
        connectionId: connection.id,
        schema: "public",
        table: "sales",
        columns: ["tenant_id", "revenue", "country"],
      });
      const definition = {
        title: "Rotation",
        charts: [
          {
            id: "total",
            title: "Revenue",
            type: "metric" as const,
            y: "total",
            query: {
              datasetId: dataset.id,
              metrics: [{ op: "sum" as const, field: "revenue", as: "total" }],
            },
          },
        ],
      };
      const dashboard = await admin.createDashboard(definition);
      const revocable = await admin.createDashboard({
        ...definition,
        title: "Revoke",
      });
      const issue = (id: string) =>
        admin.createEmbed(id, {
          allowedOrigins: [config.publicAppUrl],
          expiresIn: 60,
          rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
        });
      const old = await issue(dashboard.id),
        revokedOld = await issue(revocable.id);
      const total = async (token: string) =>
        Number(
          (await viewer(token).queryChart(dashboard.id, "total")).rows[0].total,
        );
      assert.equal(await total(old.token), 5400);
      const before = await readFile(join(dir, "metadata.json"), "utf8");
      await close();
      const newSecret = randomBytes(32).toString("hex");
      const expiresAt = Math.floor(Date.now() / 1000) + 6;
      server = await createServer({
        ...config,
        tokenSecret: newSecret,
        previousTokenSecrets: [{ secret: config.tokenSecret, expiresAt }],
      });
      baseUrl = await listen();
      admin = createClient({ baseUrl, token: config.adminToken });
      const fresh = await issue(dashboard.id),
        revokedFresh = await issue(revocable.id);
      const [payload, signature] = fresh.token.split(".");
      assert.equal(signature, embedSignature(payload, newSecret));
      assert.notEqual(signature, embedSignature(payload, config.tokenSecret));
      assert.equal(await total(old.token), 5400);
      assert.equal(await total(fresh.token), 5400);
      const afterState = JSON.parse(
        await readFile(join(dir, "metadata.json"), "utf8"),
      );
      const {
        audit: beforeAudit,
        embedSessions: beforeSessions,
        ...beforeAssets
      } = JSON.parse(before);
      const {
        audit: afterAudit,
        embedSessions: afterSessions,
        ...afterAssets
      } = afterState;
      assert.deepEqual(afterAssets, beforeAssets);
      assert.ok(afterSessions.length > beforeSessions.length);
      assert.ok(
        beforeSessions.every((s: { id: string }) =>
          afterSessions.some((a: { id: string }) => a.id === s.id),
        ),
      );
      assert.ok(
        afterAudit.events
          .filter(
            (e: { sequence: number }) => e.sequence >= beforeAudit.nextSequence,
          )
          .every((e: { action: string }) =>
            ["query.execute", "embed.issue"].includes(e.action),
          ),
      );
      await assert.rejects(
        viewer(old.token, "http://wrong.example").getDashboard(dashboard.id),
        errorCode("ORIGIN_DENIED"),
      );
      await admin.revokeEmbeds(revocable.id);
      for (const token of [revokedOld.token, revokedFresh.token])
        await assert.rejects(
          viewer(token).getDashboard(revocable.id),
          errorCode("FORBIDDEN"),
        );
      await new Promise((r) =>
        setTimeout(r, Math.max(0, expiresAt * 1000 - Date.now()) + 50),
      );
      await assert.rejects(
        viewer(old.token).getDashboard(dashboard.id),
        errorCode("UNAUTHORIZED"),
      );
      assert.equal(await total(fresh.token), 5400);
      await close();
      server = await createServer({
        ...config,
        tokenSecret: newSecret,
        previousTokenSecrets: [],
      });
      baseUrl = await listen();
      assert.equal(await total(fresh.token), 5400);
      await assert.rejects(
        viewer(old.token).getDashboard(dashboard.id),
        errorCode("UNAUTHORIZED"),
      );
    } finally {
      await close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
