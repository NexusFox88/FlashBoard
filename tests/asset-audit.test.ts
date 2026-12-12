import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import {
  appendAudit,
  auditPage,
  newAuditContext,
} from "../apps/server/src/asset-audit.js";
import { parseMetadata, type State } from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseInvocation } from "../packages/cli/src/commands.js";

for (const backend of ["json", "sqlite"] as const)
  test(`${backend}: revisions and audit follow actual transactions and queries without secrets`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-assets-audit-"));
    const file = join(dir, "source.db");
    const db = new Database(file);
    db.exec(
      "CREATE TABLE sales (amount INT, tenant TEXT); INSERT INTO sales VALUES (7,'tenant-sensitive'),(9,'other')",
    );
    const config = {
      dataDir: join(dir, "state"),
      metadataBackend: backend,
      adminToken: "synthetic-audit-admin-token-never-log",
      tokenSecret: "synthetic-audit-signing-token-never-log",
      connectionKey: Buffer.alloc(32, 6).toString("base64"),
      port: 0,
    };
    let server = await createServer(config);
    const start = async () => {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    };
    const stop = async () => {
      server.close();
      await once(server, "close");
    };
    try {
      let baseUrl = await start();
      let admin = createClient({ baseUrl, token: config.adminToken });
      const conn = await admin.createConnection({
        name: "private-connection-name",
        connectionString: `sqlite://${file}`,
      });
      const definition = {
        name: "private-dataset-name",
        connectionId: conn.id,
        schema: "main",
        table: "sales",
        columns: ["amount", "tenant"],
      };
      const ds = await admin.createDataset(definition);
      const v1 = await admin.getAssetRevision("dataset", ds.id);
      assert.equal(v1.version, 1);
      const grant = await admin.createServiceCredential({
        name: "private-agent-name",
        scopes: [
          "datasets:read",
          "datasets:write",
          "queries:execute",
          "dashboards:read",
        ],
        connectionIds: [conn.id],
        expiresIn: 60,
      });
      const agent = createClient({ baseUrl, token: grant.token });
      await assert.rejects(
        agent.listAudit(),
        (e: unknown) =>
          e instanceof ApiError && e.code === "INSUFFICIENT_SCOPE",
      );
      const updates = await Promise.allSettled(
        ["A", "B"].map((name) =>
          agent.updateDataset(
            ds.id,
            { ...definition, name },
            { expectedVersion: 1 },
          ),
        ),
      );
      assert.equal(updates.filter((r) => r.status === "fulfilled").length, 1);
      const rejected = updates.find(
        (r) => r.status === "rejected",
      ) as PromiseRejectedResult;
      assert.equal(rejected.reason.code, "REVISION_CONFLICT");
      assert.equal((await agent.getAssetRevision("dataset", ds.id)).version, 2);
      const dash = await admin.createDashboard({
        title: "private-dashboard-title",
        charts: [
          {
            id: "private-chart-name",
            title: "private-chart-title",
            type: "metric",
            query: {
              datasetId: ds.id,
              metrics: [{ field: "amount", op: "sum", as: "total" }],
            },
          },
        ],
      });
      const dashInput = { title: dash.title, charts: dash.charts };
      await admin.updateDashboard(dash.id, dashInput, { expectedVersion: 1 });
      assert.equal(
        (await admin.getAssetRevision("dashboard", dash.id)).version,
        2,
      );
      await assert.rejects(
        admin.updateDashboard(dash.id, dashInput, { expectedVersion: 1 }),
        (e: unknown) => e instanceof ApiError && e.code === "REVISION_CONFLICT",
      );
      assert.throws(() =>
        admin.updateDashboard(dash.id, dashInput, {
          expectedVersion: 2,
          expectedRevision: dash.updatedAt,
        }),
      );
      const embed = await admin.createEmbed(dash.id, {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant", op: "eq", value: "tenant-sensitive" }],
      });
      const embedded = createClient({
        baseUrl,
        token: embed.token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init?.headers)),
              Origin: "http://localhost:4173",
            },
          }),
      });
      assert.equal(
        (await embedded.queryChart(dash.id, "private-chart-name")).rows[0]
          .total,
        7,
      );
      assert.equal(
        (
          await agent.query({
            datasetId: ds.id,
            metrics: [{ field: "amount", op: "sum", as: "total" }],
          })
        ).rows[0].total,
        16,
      );
      db.exec("DROP TABLE sales");
      await assert.rejects(agent.query({ datasetId: ds.id }));
      const audit = await admin.listAudit();
      assert.ok(
        audit.events.some(
          (e) =>
            e.action === "dataset.update" &&
            e.actor.kind === "service" &&
            e.actor.id === grant.credential.id &&
            e.changes?.[0].version === 2,
        ),
      );
      assert.equal(
        audit.events.filter((e) => e.action === "dataset.update").length,
        1,
      );
      const queryEvents = audit.events.filter(
        (e) => e.action === "query.execute",
      );
      assert.equal(
        queryEvents.filter((e) => e.outcome === "started").length,
        3,
      );
      assert.equal(
        queryEvents.filter((e) => e.outcome === "success").length,
        2,
      );
      assert.equal(
        queryEvents.filter((e) => e.outcome === "failure").length,
        1,
      );
      assert.ok(
        queryEvents.some(
          (e) => e.actor.kind === "embed" && e.actor.id === dash.id,
        ),
      );
      for (const first of queryEvents.filter((e) => e.outcome === "started"))
        assert.equal(
          queryEvents.filter((e) => e.requestId === first.requestId).length,
          2,
        );
      const serialized = JSON.stringify(audit);
      for (const secret of [
        config.adminToken,
        config.tokenSecret,
        config.connectionKey,
        grant.token,
        embed.token,
        file,
        "tenant-sensitive",
        "private-connection-name",
        "private-dataset-name",
        "private-agent-name",
        "private-dashboard-title",
        "private-chart-name",
        "private-chart-title",
        "amount",
        "tokenHash",
      ])
        assert.equal(serialized.includes(secret), false, secret);
      const first = await admin.listAudit(0, 2);
      const second = await admin.listAudit(first.nextCursor, 2);
      assert.equal(second.events[0].sequence, first.nextCursor + 1);
      const response = await fetch(baseUrl + `/api/assets/dataset/${ds.id}`, {
        headers: {
          Authorization: `Bearer ${config.adminToken}`,
          Origin: "http://localhost:4173",
        },
      });
      assert.equal(response.headers.get("etag"), '"v2"');
      assert.equal(
        response.headers.get("access-control-allow-origin"),
        "http://localhost:4173",
      );
      assert.match(response.headers.get("x-request-id")!, /^[a-f0-9-]{36}$/);
      await response.arrayBuffer();
      const before = await readMetadataSnapshot(config.dataDir);
      await stop();
      server = await createServer(config);
      baseUrl = await start();
      admin = createClient({ baseUrl, token: config.adminToken });
      assert.deepEqual((await admin.listAudit()).events, before.audit!.events);
      assert.equal((await admin.getAssetRevision("dataset", ds.id)).version, 2);
      await admin.deleteDashboard(dash.id);
      await admin.deleteDataset(ds.id);
      assert.equal(
        (await admin.getAssetRevision("dataset", ds.id)).deleted,
        true,
      );
      assert.equal((await admin.getAssetRevision("dataset", ds.id)).version, 3);
    } finally {
      db.close();
      if (server.listening) await stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

test("SQLite cannot commit an asset without its audit event", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-atomic-audit-"));
  const server = await createServer({
    dataDir: dir,
    metadataBackend: "sqlite",
    adminToken: "synthetic-atomic-audit-admin-token",
    tokenSecret: "synthetic-atomic-audit-signing-token",
    connectionKey: Buffer.alloc(32).toString("base64"),
  });
  let db: Database.Database | undefined;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const client = createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      token: "synthetic-atomic-audit-admin-token",
    });
    const before = await readMetadataSnapshot(dir);
    db = new Database(join(dir, "metadata.sqlite"));
    db.exec(
      "CREATE TRIGGER fail_commit BEFORE UPDATE ON metadata_state BEGIN SELECT RAISE(ABORT,'private storage failure'); END",
    );
    await assert.rejects(
      client.createConnection({
        name: "not saved",
        connectionString: "sqlite:///synthetic.db",
      }),
      (e: unknown) =>
        e instanceof ApiError && e.code === "METADATA_WRITE_FAILED",
    );
    assert.deepEqual(await readMetadataSnapshot(dir), before);
    db.exec("DROP TRIGGER fail_commit");
    await client.createConnection({
      name: "saved",
      connectionString: "sqlite:///synthetic.db",
    });
    assert.equal((await client.listAudit()).events.length, 1);
    assert.equal((await client.listConnections()).length, 1);
  } finally {
    db?.close();
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});

test("bounded audit reports retention gaps and metadata rejects corrupt sequences", () => {
  const state: State = {
    schemaVersion: 24,
    connections: [],
    datasets: [],
    dashboards: [],
  };
  for (let i = 0; i < 1005; i++)
    appendAudit(state, newAuditContext(), "query.execute", "success");
  const first = auditPage(state, 0, 100);
  assert.equal(first.retentionLimit, 1000);
  assert.equal(first.oldestSequence, 6);
  assert.equal(first.historyTruncated, true);
  assert.equal(first.events.length, 100);
  assert.equal(auditPage(state, first.nextCursor, 100).historyTruncated, false);
  assert.equal(parseMetadata(state).audit!.events.length, 1000);
  assert.throws(() => parseMetadata({ ...state, schemaVersion: 3 }));
  state.audit!.events[0].sequence = 1;
  assert.throws(() => parseMetadata(state));
  assert.deepEqual(
    parseInvocation(["datasets", "update", "id", "file", "--if-version", "2"]),
    ["datasets", "update", "id", "file", "--if-version", "2"],
  );
  for (const v of ["0", "-1", "1.1", "NaN", "9007199254740992"]) {
    assert.throws(() =>
      parseInvocation(["datasets", "update", "id", "file", "--if-version", v]),
    );
  }
  assert.throws(() => parseInvocation(["audit", "-1"]));
});
