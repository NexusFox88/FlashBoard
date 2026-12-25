import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createClient, ApiError } from "@flash_board/client";
import type {
  DraftInput,
  SemanticViewInput,
  DashboardInput,
  ServiceScope,
} from "@flash_board/schema";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
const run = promisify(execFile);
const denied = (code: string) => (error: unknown) =>
  error instanceof ApiError && error.code === code;
for (const engine of ["sqlite", "duckdb"] as const)
  for (const backend of ["json", "sqlite"] as const)
    test(`${engine}/${backend}: unpublished preview, atomic dependency migration, scoped publication and whole-graph rollback`, async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-release-")),
        file = join(dir, "source.db");
      const sql =
        "CREATE TABLE sales(id INTEGER,amount INTEGER,revenue INTEGER,tenant VARCHAR);INSERT INTO sales VALUES(1,7,70,'alpha'),(2,9,90,'beta')";
      if (engine === "sqlite") {
        const db = new Database(file);
        db.exec(sql);
        db.close();
      } else {
        const db = await DuckDBInstance.create(file);
        const c = await db.connect();
        await c.run(sql);
        c.closeSync();
        db.closeSync();
      }
      const config = {
        dataDir: join(dir, "state"),
        metadataBackend: backend,
        adminToken: "release-test-administrator-private",
        tokenSecret: "release-test-signing-secret-private",
        connectionKey: Buffer.alloc(32, 3).toString("base64"),
        sqlPython: process.env.SQL_PYTHON,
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
      let baseUrl = await start(),
        admin = createClient({ baseUrl, token: config.adminToken });
      const viewer = (token: string) =>
        createClient({
          baseUrl,
          token,
          fetch: (url, init) =>
            fetch(url, {
              ...init,
              headers: {
                ...Object.fromEntries(new Headers(init?.headers)),
                Origin: "https://host.example",
              },
            }),
        });
      try {
        const conn = await admin.createConnection({
          name: "Sales",
          connectionString: `${engine}://${file}`,
        });
        const definition = {
          name: "Orders",
          connectionId: conn.id,
          schema: "main",
          table: "sales",
          columns: ["id", "amount", "tenant"],
        };
        const ds = await admin.createDataset(definition);
        const model: SemanticViewInput = {
          name: "Metrics",
          datasetId: ds.id,
          grain: { kind: "rows", keys: ["id"] },
          dimensions: [{ field: "tenant", type: "string", label: "Tenant" }],
          metrics: [
            {
              id: "revenue",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "amount",
            },
          ],
        };
        const view = await admin.createSemanticView(model);
        const query = {
          datasetId: ds.id,
          semantic: { viewId: view.id, metrics: ["revenue"] },
        };
        const dashboard: DashboardInput = {
          title: "Live revenue",
          charts: [
            {
              id: "revenue",
              title: "Revenue",
              type: "metric",
              query,
              showExplanation: true,
            },
          ],
        };
        const dash = await admin.createDashboard(dashboard);
        const policy = {
          allowedOrigins: ["https://host.example"],
          rowFilters: [{ field: "tenant", op: "eq" as const, value: "alpha" }],
        };
        const oldViewer = viewer(
          (await admin.createEmbed(dash.id, policy)).token,
        );
        const proposedDs = {
          ...definition,
          columns: ["id", "revenue", "tenant"],
        };
        const proposedModel: SemanticViewInput = {
          ...model,
          metrics: [
            {
              id: "revenue",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "revenue",
            },
          ],
        };
        await assert.rejects(
          admin.updateDataset(ds.id, proposedDs, { expectedVersion: 1 }),
        );
        const newDashId = randomUUID();
        const input: DraftInput = {
          name: "Revenue v2",
          assets: [
            {
              kind: "dataset",
              id: ds.id,
              expectedVersion: 1,
              definition: proposedDs,
            },
            {
              kind: "semanticView",
              id: view.id,
              expectedVersion: 1,
              definition: proposedModel,
            },
            {
              kind: "dashboard",
              id: dash.id,
              expectedVersion: 1,
              definition: { ...dashboard, title: "Migrated revenue" },
            },
            {
              kind: "dashboard",
              id: newDashId,
              expectedVersion: 0,
              definition: { ...dashboard, title: "New dashboard" },
            },
          ],
        };
        const grants = async (
          scopes: ServiceScope[],
          connectionIds: string[] = [conn.id],
        ) => {
          const issued = await admin.createServiceCredential({
            name: "Release actor",
            scopes,
            connectionIds,
            expiresIn: 600,
          });
          return createClient({ baseUrl, token: issued.token });
        };
        const editor = await grants([
          "releases:read",
          "releases:write",
          "datasets:read",
          "dashboards:read",
          "queries:execute",
        ]);
        const reviewer = await grants([
          "releases:read",
          "datasets:read",
          "dashboards:read",
          "queries:execute",
        ]);
        const publisher = await grants([
          "releases:read",
          "releases:publish",
          "datasets:read",
          "dashboards:read",
          "queries:execute",
        ]);
        const other = await admin.createConnection({
          name: "Other",
          connectionString: `${engine}://${file}`,
        });
        const outside = await grants(
          [
            "releases:read",
            "releases:publish",
            "datasets:read",
            "dashboards:read",
            "queries:execute",
          ],
          [other.id],
        );
        const draft = await editor.createDraft(input);
        assert.equal(draft.status, "draft");
        await assert.rejects(
          editor.updateDataset(ds.id, proposedDs, {
            expectedVersion: (await editor.getAssetRevision("dataset", ds.id))
              .version,
          }),
          denied("INSUFFICIENT_SCOPE"),
        );
        await assert.rejects(
          editor.updateDashboard(dash.id, dashboard, {
            expectedVersion: (
              await editor.getAssetRevision("dashboard", dash.id)
            ).version,
          }),
          denied("INSUFFICIENT_SCOPE"),
        );
        const editing = await editor.createDraft(input);
        const opts = { expectedVersion: 1, dashboardId: newDashId, policy };
        const grant = await admin.createServiceCredential({
          name: "Preview reviewer",
          scopes: [
            "releases:read",
            "datasets:read",
            "dashboards:read",
            "queries:execute",
            "embeds:write",
          ],
          expiresIn: 600,
          connectionIds: [conn.id],
        });
        const issuer = createClient({ baseUrl, token: grant.token });
        await assert.rejects(
          reviewer.createDraftEmbed(editing.id, opts),
          denied("INSUFFICIENT_SCOPE"),
        );
        await assert.rejects(
          issuer.createDraftEmbed(editing.id, {
            ...opts,
            dashboardId: randomUUID(),
          }),
          denied("PREVIEW_OUTSIDE_DRAFT"),
        );
        await assert.rejects(
          issuer.createDraftEmbed(editing.id, { ...opts, expectedVersion: 2 }),
          denied("REVISION_CONFLICT"),
        );
        await assert.rejects(
          issuer.createDraftEmbed(editing.id, {
            ...opts,
            policy: { ...policy, expiresIn: 301 },
          }),
          denied("VALIDATION_ERROR"),
        );
        const session = await issuer.createDraftEmbed(editing.id, opts);
        assert.equal(session.published, false);
        const scopedPreview = viewer(session.token);
        const candidate = await scopedPreview.getDashboard(newDashId);
        assert.equal(candidate.title, "New dashboard");
        assert.equal(candidate.preview?.draftId, editing.id);
        const reviewed = await scopedPreview.queryChart(
          newDashId,
          "revenue",
          [],
          { explain: true },
        );
        assert.equal(Number(reviewed.rows[0].revenue), 70);
        assert.ok(reviewed.explanation);
        await assert.rejects(
          scopedPreview.getDashboard(dash.id),
          denied("FORBIDDEN"),
        );
        await assert.rejects(
          scopedPreview.getDraft(editing.id),
          denied("FORBIDDEN"),
        );
        await assert.rejects(
          createClient({ baseUrl, token: session.token }).getDashboard(
            newDashId,
          ),
          denied("ORIGIN_DENIED"),
        );
        assert.equal(
          (
            await issuer.revokeEmbedSessions(newDashId, {
              sessionId: session.sessionId,
            })
          ).revoked,
          1,
        );
        await assert.rejects(
          scopedPreview.getDashboard(newDashId),
          denied("FORBIDDEN"),
        );
        const withdrawn = await issuer.createDraftEmbed(editing.id, opts);
        await admin.revokeServiceCredential(grant.credential.id);
        await assert.rejects(
          viewer(withdrawn.token).queryChart(newDashId, "revenue"),
          denied("FORBIDDEN"),
        );
        const beforeEdit = await admin.createDraftEmbed(editing.id, opts);
        const races = await Promise.allSettled(
          ["A", "B"].map((name) =>
            editor.updateDraft(editing.id, { ...input, name }, 1),
          ),
        );
        assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(
          (races.find((r) => r.status === "rejected") as PromiseRejectedResult)
            .reason.code,
          "REVISION_CONFLICT",
        );
        await assert.rejects(
          viewer(beforeEdit.token).queryChart(newDashId, "revenue"),
          denied("FORBIDDEN"),
        );
        const beforeDelete = await admin.createDraftEmbed(editing.id, {
          ...opts,
          expectedVersion: 2,
        });
        await editor.deleteDraft(editing.id, 2);
        await assert.rejects(
          viewer(beforeDelete.token).getDashboard(newDashId),
          denied("FORBIDDEN"),
        );
        assert.equal(
          (await reviewer.checkDraft(draft.id, { expectedVersion: 1 })).valid,
          true,
        );
        const preview = await reviewer.previewDraft(draft.id, {
          expectedVersion: 1,
          query: {
            ...query,
            filters: [{ field: "tenant", op: "eq", value: "alpha" }],
          },
        });
        assert.equal(preview.mode, "author-preview");
        assert.equal(Number(preview.result.rows[0].revenue), 70);
        assert.equal(
          Number(
            (await oldViewer.queryChart(dash.id, "revenue")).rows[0].revenue,
          ),
          7,
        );
        assert.equal((await admin.getDashboard(dash.id)).title, "Live revenue");
        await assert.rejects(
          admin.getDashboard(newDashId),
          denied("NOT_FOUND"),
        );
        await assert.rejects(oldViewer.getDraft(draft.id));
        await assert.rejects(
          editor.publishDraft(draft.id, { expectedVersion: 1 }),
          denied("INSUFFICIENT_SCOPE"),
        );
        assert.deepEqual(await outside.listDrafts(), []);
        await assert.rejects(
          outside.publishDraft(draft.id, { expectedVersion: 1 }),
          denied("RESOURCE_FORBIDDEN"),
        );
        const broken = await editor.createDraft({
          ...input,
          assets: input.assets.filter((a) => a.kind !== "semanticView"),
        });
        await assert.rejects(
          publisher.publishDraft(broken.id, { expectedVersion: 1 }),
          denied("RELEASE_DEPENDENCY_INVALID"),
        );
        assert.equal(
          (await admin.getAssetRevision("dataset", ds.id)).version,
          1,
        );
        await editor.deleteDraft(broken.id, 1);
        if (backend === "sqlite") {
          const store = new Database(join(config.dataDir, "metadata.sqlite"));
          const before = await readMetadataSnapshot(config.dataDir);
          try {
            store.exec(
              "CREATE TRIGGER reject_release BEFORE UPDATE ON metadata_state BEGIN SELECT RAISE(ABORT,'failure');END",
            );
            await assert.rejects(
              publisher.publishDraft(draft.id, { expectedVersion: 1 }),
              denied("METADATA_WRITE_FAILED"),
            );
            assert.deepEqual(
              await readMetadataSnapshot(config.dataDir),
              before,
            );
          } finally {
            store.exec("DROP TRIGGER reject_release");
            store.close();
          }
        }
        const published = await publisher.publishDraft(draft.id, {
          expectedVersion: 1,
        });
        assert.equal(published.before.length, 4);
        assert.equal(published.after.length, 4);
        assert.equal(
          (await admin.getAssetRevision("dataset", ds.id)).version,
          2,
        );
        assert.equal(
          (await admin.getAssetRevision("semanticView", view.id)).version,
          2,
        );
        assert.equal((await admin.getDraft(draft.id)).status, "published");
        await assert.rejects(
          editor.updateDraft(draft.id, input, 2),
          denied("DRAFT_PUBLISHED"),
        );
        await assert.rejects(oldViewer.queryChart(dash.id, "revenue"));
        const newViewer = viewer(
          (await admin.createEmbed(dash.id, policy)).token,
        );
        assert.equal(
          Number(
            (await newViewer.queryChart(dash.id, "revenue")).rows[0].revenue,
          ),
          70,
        );
        const added = await admin.createDashboard({
          ...dashboard,
          title: "New dependent",
        });
        await assert.rejects(
          publisher.rollbackRelease(published.id, { expectedVersion: 1 }),
          denied("RELEASE_DEPENDENCY_CHANGED"),
        );
        await admin.deleteDashboard(added.id);
        if (backend === "sqlite") {
          const store = new Database(join(config.dataDir, "metadata.sqlite"));
          const stable = await readMetadataSnapshot(config.dataDir);
          try {
            store.exec(
              "CREATE TRIGGER reject_rollback BEFORE UPDATE ON metadata_state BEGIN SELECT RAISE(ABORT,'failure');END",
            );
            await assert.rejects(
              publisher.rollbackRelease(published.id, { expectedVersion: 1 }),
              denied("METADATA_WRITE_FAILED"),
            );
            assert.deepEqual(
              await readMetadataSnapshot(config.dataDir),
              stable,
            );
          } finally {
            store.exec("DROP TRIGGER reject_rollback");
            store.close();
          }
        }
        const post = await readMetadataSnapshot(config.dataDir);
        assert.throws(() => parseMetadata({ ...post, schemaVersion: 24 }));
        for (const secret of [
          config.adminToken,
          config.tokenSecret,
          config.connectionKey,
          file,
        ])
          assert.equal(
            JSON.stringify([post.drafts, post.releases]).includes(secret),
            false,
          );
        await stop();
        server = await createServer(config);
        baseUrl = await start();
        admin = createClient({ baseUrl, token: config.adminToken });
        assert.equal((await admin.getRelease(published.id)).status, "applied");
        const fileOptions = join(dir, "rollback.json");
        await writeFile(fileOptions, JSON.stringify({ expectedVersion: 1 }));
        const cli = await run(
          process.execPath,
          [
            "packages/cli/dist/index.js",
            "releases",
            "rollback",
            published.id,
            fileOptions,
          ],
          {
            env: {
              ...process.env,
              FLASHBOARD_URL: baseUrl,
              FLASHBOARD_ADMIN_TOKEN: config.adminToken,
            },
          },
        );
        const rollback = JSON.parse(cli.stdout);
        assert.equal(rollback.operation, "rollback");
        assert.equal(rollback.rollbackOf, published.id);
        assert.equal(
          (await admin.getRelease(published.id)).status,
          "rolledBack",
        );
        assert.equal(
          (await admin.getAssetRevision("dataset", ds.id)).version,
          3,
        );
        assert.equal(
          (await admin.getAssetRevision("semanticView", view.id)).version,
          3,
        );
        assert.equal((await admin.getDashboard(dash.id)).title, "Live revenue");
        await assert.rejects(
          admin.getDashboard(newDashId),
          denied("NOT_FOUND"),
        );
        const recovered = viewer(
          (await admin.createEmbed(dash.id, policy)).token,
        );
        assert.equal(
          Number(
            (await recovered.queryChart(dash.id, "revenue")).rows[0].revenue,
          ),
          7,
        );
        const events = (await admin.listAudit()).events;
        assert.ok(
          events.some(
            (e) => e.action === "release.publish" && e.changes?.length === 4,
          ),
        );
        assert.ok(
          events.some(
            (e) => e.action === "release.rollback" && e.changes?.length === 4,
          ),
        );
        assert.ok(events.some((e) => e.action === "draft.create"));
        await assert.rejects(
          admin.rollbackRelease(published.id, { expectedVersion: 2 }),
          denied("RELEASE_ROLLED_BACK"),
        );
        // A rollback is itself a release: undo it atomically, without overwriting unrelated IDs.
        const redo = await admin.rollbackRelease(rollback.id, {
          expectedVersion: 1,
        });
        assert.equal(redo.operation, "rollback");
        assert.equal(
          (await admin.getDashboard(newDashId)).title,
          "New dashboard",
        );
        // Any later edit inside the captured component prevents an old release from overwriting it.
        await admin.updateSemanticView(
          view.id,
          {
            ...proposedModel,
            name: "Later edit",
          },
          {
            expectedVersion: (
              await admin.getAssetRevision("semanticView", view.id)
            ).version,
          },
        );
        await assert.rejects(
          admin.rollbackRelease(redo.id, { expectedVersion: 1 }),
          denied("REVISION_CONFLICT"),
        );
      } finally {
        if (server.listening) await stop();
        await rm(dir, { recursive: true, force: true });
      }
    });

test(
  "SQL drafts keep validation identities transient and publish/rollback recheck actual source contracts",
  { skip: !process.env.SQL_PYTHON },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-release-sql-")),
      file = join(dir, "source.db"),
      db = new Database(file);
    db.exec(
      "CREATE TABLE sales(id INTEGER,amount INTEGER,tenant TEXT);INSERT INTO sales VALUES(1,7,'private-release-tenant'),(2,9999,'other')",
    );
    const server = await createServer({
      dataDir: join(dir, "state"),
      adminToken: "release-sql-administrator-private",
      tokenSecret: "release-sql-signing-secret-private",
      connectionKey: Buffer.alloc(32, 4).toString("base64"),
      sqlPython: process.env.SQL_PYTHON,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const admin = createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      token: "release-sql-administrator-private",
    });
    try {
      const c = await admin.createConnection({
        name: "SQL",
        connectionString: `sqlite://${file}`,
      });
      const validation = { identity: { tenant: "private-release-tenant" } };
      const sql = {
        text: "SELECT id,amount FROM sales WHERE tenant=:tenant",
        parameters: [
          {
            name: "tenant",
            type: "string" as const,
            source: "identity" as const,
          },
        ],
      };
      const ds = await admin.createDataset({
        name: "SQL orders",
        connectionId: c.id,
        columns: ["id", "amount"],
        sql,
        validation,
      });
      const dashboard = {
        title: "SQL",
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric" as const,
            query: {
              datasetId: ds.id,
              metrics: [{ op: "sum" as const, field: "amount", as: "total" }],
            },
          },
        ],
      };
      const dash = await admin.createDashboard(dashboard);
      const input: DraftInput = {
        name: "Multiply",
        assets: [
          {
            kind: "dataset",
            id: ds.id,
            expectedVersion: 1,
            definition: {
              name: "SQL orders",
              connectionId: c.id,
              columns: ["id", "amount"],
              sql: {
                ...sql,
                text: "SELECT id,amount*10 AS amount FROM sales WHERE tenant=:tenant",
              },
            },
          },
        ],
      };
      await assert.rejects(
        admin.createDraft({
          ...input,
          assets: [
            {
              ...input.assets[0],
              definition: { ...input.assets[0].definition, validation },
            },
          ],
        } as never),
      );
      const incomplete = await admin.createDraft(input);
      await assert.rejects(
        admin.checkDraft(incomplete.id, {
          expectedVersion: 1,
          validation: { [ds.id]: validation },
        }),
        denied("SQL_FIELD_CONTRACT_CHANGED"),
      );
      await admin.deleteDraft(incomplete.id, 1);
      input.assets.push({
        kind: "dashboard",
        id: dash.id,
        expectedVersion: 1,
        definition: dashboard,
      });
      const draft = await admin.createDraft(input),
        options = { expectedVersion: 1, validation: { [ds.id]: validation } };
      await assert.rejects(
        admin.checkDraft(draft.id, { expectedVersion: 1 }),
        denied("SQL_PARAMETER_REQUIRED"),
      );
      const readerGrant = await admin.createServiceCredential({
        name: "SQL reviewer",
        scopes: [
          "releases:read",
          "datasets:read",
          "dashboards:read",
          "queries:execute",
        ],
        connectionIds: [c.id],
        expiresIn: 300,
      });
      const reviewer = createClient({
        baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        token: readerGrant.token,
      });
      await reviewer.checkDraft(draft.id, options);
      await assert.rejects(
        reviewer.previewSql({
          connectionId: c.id,
          sql,
          identity: validation.identity,
        }),
        denied("INSUFFICIENT_SCOPE"),
      );
      assert.equal(
        (
          await admin.previewDraft(draft.id, {
            ...options,
            query: {
              ...dashboard.charts[0].query,
              identity: validation.identity,
            },
          })
        ).result.rows[0].total,
        70,
      );
      const published = await admin.publishDraft(draft.id, options);
      assert.equal(
        published.after.length,
        2,
        "dataset and dashboard publish together",
      );
      const state = await readMetadataSnapshot(join(dir, "state"));
      assert.equal(
        JSON.stringify([state.drafts, state.releases]).includes(
          "private-release-tenant",
        ),
        false,
      );
      db.exec("ALTER TABLE sales RENAME COLUMN amount TO unavailable");
      await assert.rejects(admin.rollbackRelease(published.id, options));
      assert.equal((await admin.getRelease(published.id)).status, "applied");
      assert.equal((await admin.getAssetRevision("dataset", ds.id)).version, 2);
      db.exec("ALTER TABLE sales RENAME COLUMN unavailable TO amount");
      await admin.rollbackRelease(published.id, options);
      assert.equal(
        (
          await admin.query({
            ...dashboard.charts[0].query,
            identity: validation.identity,
          })
        ).rows[0].total,
        7,
      );
      assert.equal((await admin.getDashboard(dash.id)).title, "SQL");
    } finally {
      db.close();
      server.close();
      await once(server, "close");
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test("publication discards stale preparation and revoked actors without committing a partial graph", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-release-race-")),
    file = join(dir, "source.db");
  const db = new Database(file);
  db.exec("CREATE TABLE sales(amount INTEGER);INSERT INTO sales VALUES(7)");
  db.close();
  let entered: (() => void) | undefined,
    unblock: (() => void) | undefined,
    barrier: Promise<void> | undefined;
  class HeldSQLite extends SQLiteExecutor {
    override async catalog(...args: Parameters<SQLiteExecutor["catalog"]>) {
      const result = await super.catalog(...args);
      if (barrier) {
        const held = barrier;
        barrier = undefined;
        entered!();
        await held;
      }
      return result;
    }
  }
  const config = {
    dataDir: join(dir, "state"),
    adminToken: "release-race-administrator-private",
    tokenSecret: "release-race-signature-private-32",
    connectionKey: Buffer.alloc(32, 4).toString("base64"),
  };
  const server = await createServer(config, { executor: new HeldSQLite() });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    admin = createClient({ baseUrl, token: config.adminToken });
  const hold = () => {
    const ready = new Promise<void>((r) => {
      entered = r;
    });
    barrier = new Promise<void>((r) => {
      unblock = r;
    });
    return ready;
  };
  try {
    const c = await admin.createConnection({
      name: "Source",
      connectionString: `sqlite://${file}`,
    });
    const definition = {
      name: "Original",
      connectionId: c.id,
      schema: "main",
      table: "sales",
      columns: ["amount"],
    };
    const ds = await admin.createDataset(definition);
    let draft = await admin.createDraft({
      name: "Edit",
      assets: [
        {
          kind: "dataset",
          id: ds.id,
          expectedVersion: 1,
          definition: { ...definition, name: "Release value" },
        },
      ],
    });
    let ready = hold();
    const pending = admin.publishDraft(draft.id, { expectedVersion: 1 });
    const rejection = assert.rejects(pending, denied("RELEASE_GRAPH_CHANGED"));
    await ready;
    await admin.updateDataset(
      ds.id,
      { ...definition, name: "Concurrent live value" },
      { expectedVersion: 1 },
    );
    unblock!();
    await rejection;
    assert.equal((await admin.listReleases()).length, 0);
    assert.equal((await admin.listDatasets())[0].name, "Concurrent live value");
    draft = await admin.updateDraft(
      draft.id,
      {
        name: "Rebased",
        assets: [
          {
            kind: "dataset",
            id: ds.id,
            expectedVersion: 2,
            definition: { ...definition, name: "Release value" },
          },
        ],
      },
      1,
    );
    const grant = await admin.createServiceCredential({
      name: "Publisher",
      scopes: [
        "releases:publish",
        "datasets:read",
        "datasets:write",
        "dashboards:read",
        "dashboards:write",
        "queries:execute",
      ],
      connectionIds: [c.id],
      expiresIn: 600,
    });
    const publisher = createClient({ baseUrl, token: grant.token });
    ready = hold();
    const revoked = publisher.publishDraft(draft.id, { expectedVersion: 2 });
    const rejected = assert.rejects(revoked, denied("UNAUTHORIZED"));
    await ready;
    await admin.revokeServiceCredential(grant.credential.id);
    unblock!();
    await rejected;
    assert.equal((await admin.listReleases()).length, 0);
    assert.equal((await admin.getDraft(draft.id)).status, "draft");
    // An explicit rebase does not authorize overwriting a later dependency edit.
    await admin.updateDataset(
      ds.id,
      { ...definition, name: "Newer" },
      { expectedVersion: 2 },
    );
    await assert.rejects(
      admin.checkDraft(draft.id, { expectedVersion: 2 }),
      denied("REVISION_CONFLICT"),
    );
  } finally {
    unblock?.();
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});
