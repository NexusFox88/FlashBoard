import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import type { DataExecutor } from "../apps/server/src/data/executor.js";

test("dashboard-wide embed revocation persists, preserves content and isolates dashboards", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-revoke-"));
  const config = {
    dataDir: dir,
    port: 0,
    adminToken: randomBytes(32).toString("hex"),
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    publicAppUrl: "http://localhost:4173",
  };
  let calls = 0;
  const executor: DataExecutor = {
    validateConnection() {},
    validateQuery() {},
    async test() {},
    async catalog() {
      return {
        tables: [
          {
            schema: "main",
            name: "events",
            columns: [{ name: "amount", type: "number" }],
          },
        ],
      };
    },
    async execute() {
      calls++;
      return {
        columns: ["amount"],
        rows: [{ amount: 42 }],
        rowCount: 1,
        truncated: false,
      };
    },
  };
  let server = await createServer(config, { executor });
  const listen = async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const close = () => new Promise<void>((r) => server.close(() => r()));
  let baseUrl = await listen();
  let admin = createClient({ baseUrl, token: config.adminToken });
  const viewer = (token: string) =>
    createClient({
      baseUrl,
      token,
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", config.publicAppUrl);
        return fetch(url, { ...init, headers });
      },
    });
  const forbidden = (e: unknown) =>
    e instanceof ApiError && e.code === "FORBIDDEN";
  try {
    const connection = await admin.createConnection({
      name: "Source",
      connectionString: "test://private",
    });
    const dataset = await admin.createDataset({
      name: "Data",
      connectionId: connection.id,
      schema: "main",
      table: "events",
      columns: ["amount"],
    });
    const definition = {
      title: "Keep this title",
      charts: [
        {
          id: "total",
          title: "Keep chart",
          type: "table" as const,
          query: { datasetId: dataset.id },
        },
      ],
    };
    const dashboard = await admin.createDashboard(definition);
    const other = await admin.createDashboard({
      ...definition,
      title: "Other dashboard",
    });
    const issue = (id: string) =>
      admin.createEmbed(id, { allowedOrigins: [config.publicAppUrl] });
    const old = await issue(dashboard.id),
      otherSession = await issue(other.id);
    assert.equal(
      (await viewer(old.token).queryChart(dashboard.id, "total")).rowCount,
      1,
    );
    const before = await readFile(join(dir, "metadata.json"), "utf8");
    await assert.rejects(
      viewer(old.token).revokeEmbeds(dashboard.id),
      forbidden,
    );
    await assert.rejects(
      admin.revokeEmbeds("missing"),
      (e: unknown) => e instanceof ApiError && e.code === "NOT_FOUND",
    );
    const invalid = await fetch(
      baseUrl + `/api/dashboards/${dashboard.id}/embed/revoke`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.adminToken}`,
          "Content-Type": "application/json",
        },
        body: '{"token":"do-not-accept-partial-revocation"}',
      },
    );
    assert.equal(invalid.status, 400);
    const afterState = JSON.parse(
      await readFile(join(dir, "metadata.json"), "utf8"),
    );
    const { audit: beforeAudit, ...beforeAssets } = JSON.parse(before);
    const { audit: afterAudit, ...afterAssets } = afterState;
    assert.deepEqual(afterAssets, beforeAssets);
    assert.ok(
      afterAudit.events
        .filter(
          (e: { sequence: number }) => e.sequence >= beforeAudit.nextSequence,
        )
        .every((e: { action: string }) => ["access.denied"].includes(e.action)),
    );
    const result = await admin.revokeEmbeds(dashboard.id);
    assert.equal(result.revoked, true);
    assert.equal(result.dashboardId, dashboard.id);
    assert.ok(result.revision > dashboard.updatedAt);
    const after = await admin.getDashboard(dashboard.id);
    assert.deepEqual(after, { ...dashboard, updatedAt: result.revision });
    const count = calls;
    await assert.rejects(
      viewer(old.token).getDashboard(dashboard.id),
      forbidden,
    );
    await assert.rejects(
      viewer(old.token).queryChart(dashboard.id, "total"),
      forbidden,
    );
    await assert.rejects(
      viewer(old.token).exportChart(dashboard.id, "total"),
      forbidden,
    );
    assert.equal(calls, count);
    assert.equal(
      (await viewer(otherSession.token).queryChart(other.id, "total")).rowCount,
      1,
    );
    await assert.rejects(
      admin.updateDashboard(dashboard.id, definition, {
        expectedRevision: dashboard.updatedAt,
      }),
      (e: unknown) => e instanceof ApiError && e.code === "REVISION_CONFLICT",
    );
    const fresh = await issue(dashboard.id);
    assert.equal(
      (await viewer(fresh.token).queryChart(dashboard.id, "total")).rowCount,
      1,
    );
    await close();
    server = await createServer(config, { executor });
    baseUrl = await listen();
    admin = createClient({ baseUrl, token: config.adminToken });
    await assert.rejects(
      viewer(old.token).getDashboard(dashboard.id),
      forbidden,
    );
    assert.equal(
      (await viewer(fresh.token).queryChart(dashboard.id, "total")).rowCount,
      1,
    );
    const revokedAgain = await Promise.all([
      admin.revokeEmbeds(dashboard.id),
      admin.revokeEmbeds(dashboard.id),
    ]);
    assert.notEqual(revokedAgain[0].revision, revokedAgain[1].revision);
    await assert.rejects(
      viewer(fresh.token).getDashboard(dashboard.id),
      forbidden,
    );
    assert.equal(
      (await viewer(otherSession.token).getDashboard(other.id)).title,
      other.title,
    );
  } finally {
    await close();
    await rm(dir, { recursive: true, force: true });
  }
});
