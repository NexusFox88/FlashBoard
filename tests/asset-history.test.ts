import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import {
  createClient,
  ApiError,
  type SemanticViewInput,
} from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import { advanceAssetRevisions } from "../apps/server/src/asset-audit.js";
import {
  assetHistory,
  assetSnapshot,
  assetDifference,
  captureAssetHistory,
  HISTORY_RETENTION,
} from "../apps/server/src/asset-history.js";
import {
  CURRENT_METADATA_VERSION,
  parseMetadata,
  type State,
} from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
import { parseInvocation } from "../packages/cli/src/commands.js";

const run = promisify(execFile);
const denied = (code: string) => (error: unknown) =>
  error instanceof ApiError && error.code === code;
function transition(before: State, change: (next: State) => void) {
  const next = structuredClone(before);
  change(next);
  advanceAssetRevisions(before, next);
  captureAssetHistory(before, next);
  return next;
}

test("definition history retains imported baselines, monotonic tombstones and bounded immutable diffs", () => {
  // Imported v1 assets have no invented creation timestamp.
  let state: State = {
    schemaVersion: CURRENT_METADATA_VERSION,
    connections: [],
    dashboards: [],
    datasets: [
      {
        id: "dataset",
        connectionId: "source",
        name: "Original",
        schema: "main",
        table: "sales",
        columns: ["amount"],
      },
    ],
  };
  assert.equal(
    assetHistory(state, "dataset", "dataset").entries[0].capturedAt,
    undefined,
  );
  state = transition(state, (next) => {
    next.datasets[0].name = "Second";
  });
  assert.deepEqual(
    assetDifference(state, "dataset", "dataset", 1, 2).operations,
    [{ op: "replace", path: "/name", value: "Second" }],
  );
  const original = assetSnapshot(state, "dataset", "dataset", 1);
  assert.equal(original.kind, "dataset");
  original.definition!.name = "Changed by caller";
  const unchanged = assetSnapshot(state, "dataset", "dataset", 1);
  assert.equal(unchanged.kind, "dataset");
  assert.equal(unchanged.definition!.name, "Original");
  const noop = transition(state, () => {});
  assert.deepEqual(noop, state);
  for (let i = 3; i <= 25; i++)
    state = transition(state, (next) => {
      next.datasets[0].name = `Version ${i}`;
    });
  const history = assetHistory(state, "dataset", "dataset");
  assert.equal(history.currentVersion, 25);
  assert.equal(history.entries.length, HISTORY_RETENTION.versionsPerAsset);
  assert.equal(history.entries.at(-1)!.version, 6);
  assert.equal(history.historyTruncated, true);
  assert.throws(() => assetSnapshot(state, "dataset", "dataset", 1), {
    code: "VERSION_NOT_RETAINED",
  });
  state = transition(state, (next) => {
    next.datasets = [];
  });
  assert.equal(assetSnapshot(state, "dataset", "dataset", 26).deleted, true);
  assert.equal(
    assetHistory(state, "dataset", "dataset", (id) => id === "source")
      .currentVersion,
    26,
  );
  assert.ok(
    assetDifference(state, "dataset", "dataset", 25, 26).operations.every(
      (op) => op.op === "remove",
    ),
  );
  assert.throws(() => assetHistory(state, "dataset", "dataset", () => false), {
    code: "RESOURCE_FORBIDDEN",
  });
  assert.equal(JSON.stringify(history).includes("definition"), false);
  assert.equal(JSON.stringify(history).includes("connectionIds"), false);
});

test("global history retention is bounded by count and bytes without truncating definitions", () => {
  const before: State = {
    schemaVersion: CURRENT_METADATA_VERSION,
    connections: [],
    dashboards: [],
    datasets: [],
  };
  const many = transition(before, (next) => {
    next.datasets = Array.from({ length: 1005 }, (_, i) => ({
      id: `d${i}`,
      connectionId: "source",
      name: `Dataset ${i}`,
      schema: "main",
      table: "sales",
      columns: ["amount"],
    }));
  });
  assert.equal(many.assetHistory!.length, 1000);
  assert.equal(assetHistory(many, "dataset", "d0").entries.length, 1); // current fallback survives eviction
  const oversized = transition(before, (next) => {
    next.datasets = [
      {
        id: "huge",
        connectionId: "source",
        name: "x".repeat(HISTORY_RETENTION.totalBytes),
        schema: "main",
        table: "sales",
        columns: ["amount"],
      },
    ];
  });
  assert.equal(oversized.assetHistory?.length ?? 0, 0);
  const huge = assetSnapshot(oversized, "dataset", "huge", 1);
  assert.equal(huge.kind, "dataset");
  assert.equal(huge.definition!.name.length, HISTORY_RETENTION.totalBytes);
});

for (const backend of ["json", "sqlite"] as const)
  test(`${backend}: history restores use existing validation, permissions, conflicts and session invalidation`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-asset-history-"));
    const source = join(dir, "source.db");
    const db = new Database(source);
    db.exec(
      "CREATE TABLE sales(id INTEGER, amount INTEGER, tenant TEXT); INSERT INTO sales VALUES(1,7,'alpha'),(2,9,'beta')",
    );
    db.close();
    const config = {
      dataDir: join(dir, "state"),
      metadataBackend: backend,
      adminToken: "synthetic-history-administrator-token",
      tokenSecret: "synthetic-history-signing-token-32",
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
    let baseUrl = await start();
    let admin = createClient({ baseUrl, token: config.adminToken });
    try {
      const conn = await admin.createConnection({
        name: "Source",
        connectionString: `sqlite://${source}`,
      });
      const input = {
        name: "Sales",
        connectionId: conn.id,
        schema: "main",
        table: "sales",
        columns: ["id", "amount", "tenant"],
      };
      const ds = await admin.createDataset(input);
      const model: SemanticViewInput = {
        name: "Revenue",
        datasetId: ds.id,
        grain: { kind: "rows", keys: ["id"] },
        dimensions: [{ field: "tenant", type: "string", label: "Tenant" }],
        metrics: [
          {
            id: "revenue",
            kind: "aggregate",
            op: "sum",
            field: "amount",
            label: "Revenue",
          },
        ],
      };
      const view = await admin.createSemanticView(model);
      const dash = await admin.createDashboard({
        title: "Revenue",
        charts: [
          {
            id: "total",
            title: "Revenue",
            type: "metric",
            query: {
              datasetId: ds.id,
              semantic: { viewId: view.id, metrics: ["revenue"] },
            },
          },
        ],
      });
      const readonlyGrant = await admin.createServiceCredential({
        name: "Reader",
        scopes: ["datasets:read", "dashboards:read"],
        connectionIds: [conn.id],
        expiresIn: 300,
      });
      const reader = createClient({ baseUrl, token: readonlyGrant.token });
      assert.equal(
        (await reader.listAssetHistory("dashboard", dash.id)).currentVersion,
        1,
      );
      await assert.rejects(
        reader.restoreAssetVersion("dataset", ds.id, 1, { expectedVersion: 1 }),
        denied("INSUFFICIENT_SCOPE"),
      );
      await assert.rejects(
        admin.restoreAssetVersion("dataset", ds.id, 1, {} as never),
        denied("INVALID_CLIENT_OPTIONS"),
      );
      const embed = await admin.createEmbed(dash.id, {
        allowedOrigins: ["https://host.example"],
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      });
      const viewer = createClient({
        baseUrl,
        token: embed.token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init?.headers)),
              Origin: "https://host.example",
            },
          }),
      });
      assert.equal(
        (await viewer.queryChart(dash.id, "total")).rows[0].revenue,
        7,
      );
      await assert.rejects(viewer.listAssetHistory("dashboard", dash.id));
      const changed: SemanticViewInput = {
        ...model,
        metrics: [
          { id: "revenue", kind: "aggregate", op: "count", label: "Orders" },
        ],
      };
      await admin.updateSemanticView(view.id, changed, { expectedVersion: 1 });
      assert.equal(
        (
          await admin.query({
            datasetId: ds.id,
            semantic: { viewId: view.id, metrics: ["revenue"] },
          })
        ).rows[0].revenue,
        2,
      );
      await assert.rejects(viewer.queryChart(dash.id, "total"));
      const restored = await admin.restoreAssetVersion(
        "semanticView",
        view.id,
        1,
        { expectedVersion: 2 },
      );
      assert.equal(restored.id, view.id);
      assert.equal(
        (await admin.getAssetRevision("semanticView", view.id)).version,
        3,
      );
      assert.equal(
        (
          await admin.query({
            datasetId: ds.id,
            semantic: { viewId: view.id, metrics: ["revenue"] },
          })
        ).rows[0].revenue,
        16,
      );
      const stable = await readMetadataSnapshot(config.dataDir);
      await assert.rejects(
        admin.restoreAssetVersion("semanticView", view.id, 2, {
          expectedVersion: 2,
        }),
        denied("REVISION_CONFLICT"),
      );
      assert.deepEqual(
        (await readMetadataSnapshot(config.dataDir)).assetHistory,
        stable.assetHistory,
      );
      const beforeConcurrent = (
        await admin.getAssetRevision("dashboard", dash.id)
      ).version;
      const competing = await Promise.allSettled(
        [1, 2].map(() =>
          admin.restoreAssetVersion("dashboard", dash.id, 1, {
            expectedVersion: beforeConcurrent,
          }),
        ),
      );
      assert.equal(competing.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(
        (
          competing.find(
            (r) => r.status === "rejected",
          ) as PromiseRejectedResult
        ).reason.code,
        "REVISION_CONFLICT",
      );
      const optionsFile = join(dir, "restore.json");
      await writeFile(optionsFile, JSON.stringify({ expectedVersion: 1 }));
      await admin.updateDataset(
        ds.id,
        { ...input, name: "Renamed" },
        { expectedVersion: 1 },
      );
      await writeFile(optionsFile, JSON.stringify({ expectedVersion: 2 }));
      const cli = await run(
        process.execPath,
        [
          "packages/cli/dist/index.js",
          "history",
          "restore",
          "dataset",
          ds.id,
          "1",
          optionsFile,
        ],
        {
          env: {
            ...process.env,
            FLASHBOARD_URL: baseUrl,
            FLASHBOARD_ADMIN_TOKEN: config.adminToken,
          },
        },
      );
      assert.equal(JSON.parse(cli.stdout).name, input.name);
      assert.equal((await admin.getAssetRevision("dataset", ds.id)).version, 3);
      const diff = await admin.diffAssetVersions("dataset", ds.id, 1, 2);
      assert.deepEqual(diff.operations, [
        { op: "replace", path: "/name", value: "Renamed" },
      ]);
      const serialized = JSON.stringify(
        await readMetadataSnapshot(config.dataDir).then((s) => s.assetHistory),
      );
      for (const secret of [
        source,
        config.adminToken,
        config.tokenSecret,
        config.connectionKey,
        readonlyGrant.token,
        embed.token,
        "connectionString",
        "tokenHash",
      ])
        assert.equal(serialized.includes(secret), false, secret);
      const snapshot = await readMetadataSnapshot(config.dataDir);
      assert.equal(
        parseMetadata(snapshot).assetHistory!.length,
        snapshot.assetHistory!.length,
      );
      for (const corrupt of [
        { ...snapshot, schemaVersion: 23 },
        {
          ...snapshot,
          assetHistory: [...snapshot.assetHistory!, snapshot.assetHistory![0]],
        },
        {
          ...snapshot,
          assetHistory: [{ ...snapshot.assetHistory![0], version: 99999 }],
        },
      ])
        assert.throws(() => parseMetadata(corrupt));
      const tampered = structuredClone(snapshot);
      const latest = tampered.assetHistory!.find(
        (s) => s.kind === "dataset" && s.id === ds.id && s.version === 3,
      )!;
      assert.equal(latest.kind, "dataset");
      latest.definition!.name = "Tampered";
      assert.throws(() => parseMetadata(tampered));
      if (backend === "sqlite") {
        const store = new Database(join(config.dataDir, "metadata.sqlite"));
        try {
          store.exec(
            "CREATE TRIGGER reject_history BEFORE UPDATE ON metadata_state BEGIN SELECT RAISE(ABORT,'failure'); END",
          );
          await assert.rejects(
            admin.restoreAssetVersion("dataset", ds.id, 2, {
              expectedVersion: 3,
            }),
            denied("METADATA_WRITE_FAILED"),
          );
          assert.deepEqual(
            await readMetadataSnapshot(config.dataDir),
            snapshot,
          );
          assert.equal(
            (await admin.getAssetRevision("dataset", ds.id)).version,
            3,
          );
        } finally {
          store.exec("DROP TRIGGER reject_history");
          store.close();
        }
      }
      await stop();
      server = await createServer(config);
      baseUrl = await start();
      admin = createClient({ baseUrl, token: config.adminToken });
      assert.deepEqual(
        (await readMetadataSnapshot(config.dataDir)).assetHistory,
        snapshot.assetHistory,
      );
      await admin.deleteDashboard(dash.id);
      await admin.deleteSemanticView(view.id);
      await admin.deleteDataset(ds.id);
      assert.equal(
        (await admin.getAssetSnapshot("dataset", ds.id, 4)).deleted,
        true,
      );
      await assert.rejects(
        admin.restoreAssetVersion("dataset", ds.id, 4, { expectedVersion: 4 }),
        denied("ASSET_VERSION_DELETED"),
      );
      await assert.rejects(
        admin.restoreAssetVersion("dataset", ds.id, 1, { expectedVersion: 4 }),
        denied("NOT_FOUND"),
      );
    } finally {
      if (server.listening) await stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

test("history CLI validates versions before loading credentials", () => {
  for (const bad of ["0", "-1", "1.2", "NaN", "9007199254740992"]) {
    assert.throws(() =>
      parseInvocation(["history", "get", "dataset", "id", bad]),
    );
    assert.throws(() =>
      parseInvocation(["history", "diff", "dataset", "id", "1", bad]),
    );
  }
  assert.deepEqual(
    parseInvocation(["history", "restore", "dataset", "id", "1", "-"]),
    ["history", "restore", "dataset", "id", "1", "-"],
  );
});

test("history requires both current and historical connection scope, including unchanged dependent views", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-history-scope-"));
  const file = join(dir, "source.db");
  const db = new Database(file);
  db.exec("CREATE TABLE sales(id INTEGER, amount INTEGER, tenant TEXT)");
  db.close();
  const server = await createServer({
    dataDir: join(dir, "state"),
    adminToken: "synthetic-history-scope-administrator",
    tokenSecret: "synthetic-history-scope-signature",
    connectionKey: Buffer.alloc(32, 3).toString("base64"),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const admin = createClient({
    baseUrl,
    token: "synthetic-history-scope-administrator",
  });
  try {
    const a = await admin.createConnection({
      name: "A",
      connectionString: `sqlite://${file}`,
    });
    const b = await admin.createConnection({
      name: "B",
      connectionString: `sqlite://${file}`,
    });
    const input = {
      name: "Sales",
      connectionId: a.id,
      schema: "main",
      table: "sales",
      columns: ["id", "amount", "tenant"],
    };
    const ds = await admin.createDataset(input);
    const model: SemanticViewInput = {
      name: "Revenue",
      datasetId: ds.id,
      grain: { kind: "rows", keys: ["id"] },
      dimensions: [],
      metrics: [
        {
          id: "revenue",
          kind: "aggregate",
          op: "sum",
          field: "amount",
          label: "Revenue",
        },
      ],
    };
    const view = await admin.createSemanticView(model);
    await admin.updateSemanticView(
      view.id,
      { ...model, name: "Revenue renamed" },
      { expectedVersion: 1 },
    );
    const dash = await admin.createDashboard({
      title: "Sales",
      charts: [
        {
          id: "total",
          type: "metric",
          title: "Total",
          query: {
            datasetId: ds.id,
            metrics: [{ op: "sum", field: "amount", as: "total" }],
          },
        },
      ],
    });
    const scoped = async (
      connectionIds: string[],
      scopes: ("datasets:read" | "dashboards:read")[] = [
        "datasets:read",
        "dashboards:read",
      ],
    ) => {
      const grant = await admin.createServiceCredential({
        name: "Scoped",
        connectionIds,
        scopes,
        expiresIn: 300,
      });
      return createClient({ baseUrl, token: grant.token });
    };
    const oldOnly = await scoped([a.id]),
      newOnly = await scoped([b.id]),
      both = await scoped([a.id, b.id]),
      dashOnly = await scoped([a.id, b.id], ["dashboards:read"]);
    await assert.rejects(
      dashOnly.listAssetHistory("dashboard", dash.id),
      denied("INSUFFICIENT_SCOPE"),
    );
    await admin.updateDataset(
      ds.id,
      { ...input, connectionId: b.id },
      { expectedVersion: 1 },
    );
    for (const [kind, id] of [
      ["dataset", ds.id],
      ["semanticView", view.id],
      ["dashboard", dash.id],
    ] as const) {
      await assert.rejects(
        oldOnly.listAssetHistory(kind, id),
        denied("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        oldOnly.getAssetSnapshot(kind, id, 1),
        denied("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        newOnly.getAssetSnapshot(kind, id, 1),
        denied("VERSION_NOT_RETAINED"),
      );
      assert.equal((await both.getAssetSnapshot(kind, id, 1)).version, 1);
      const current = await newOnly.listAssetHistory(kind, id);
      assert.equal(current.entries.length, 1);
      assert.equal(current.historyTruncated, true);
      assert.equal(
        (await newOnly.getAssetSnapshot(kind, id, current.currentVersion))
          .version,
        current.currentVersion,
      );
      await assert.rejects(
        newOnly.diffAssetVersions(kind, id, 1, current.currentVersion),
        denied("VERSION_NOT_RETAINED"),
      );
    }
    assert.equal(
      (await admin.getAssetRevision("semanticView", view.id)).version,
      2,
      "dataset move does not change view definition version",
    );
    const headers = {
      Authorization: "Bearer synthetic-history-scope-administrator",
    };
    for (const suffix of [
      "diff?from=1&to=2&unexpected=true",
      "diff?from=0&to=2",
      "diff?from=1&to=9007199254740992",
      "history?unexpected=true",
    ]) {
      const res = await fetch(
        `${baseUrl}/api/assets/dataset/${ds.id}/${suffix}`,
        { headers },
      );
      assert.equal(res.status, 400);
      await res.arrayBuffer();
    }
  } finally {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  "SQL restore revalidates current source, identity and downstream field contracts",
  { skip: !process.env.SQL_PYTHON },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-history-sql-"));
    const file = join(dir, "source.db");
    const db = new Database(file);
    db.exec(
      "CREATE TABLE sales(id INTEGER,amount INTEGER,tenant TEXT);INSERT INTO sales VALUES(1,7,'history-private-tenant'),(2,900,'other')",
    );
    const server = await createServer({
      dataDir: join(dir, "state"),
      adminToken: "synthetic-history-sql-administrator",
      tokenSecret: "synthetic-history-sql-signature-32",
      connectionKey: Buffer.alloc(32, 3).toString("base64"),
      sqlPython: process.env.SQL_PYTHON,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const admin = createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      token: "synthetic-history-sql-administrator",
    });
    try {
      const conn = await admin.createConnection({
        name: "SQL source",
        connectionString: `sqlite://${file}`,
      });
      const validation = { identity: { tenant: "history-private-tenant" } };
      const input = {
        name: "SQL sales",
        connectionId: conn.id,
        columns: ["amount"],
        sql: {
          text: "SELECT amount FROM sales WHERE tenant=:tenant",
          parameters: [
            {
              name: "tenant",
              type: "string" as const,
              source: "identity" as const,
            },
          ],
        },
        validation,
      };
      const ds = await admin.createDataset(input);
      await admin.updateDataset(
        ds.id,
        {
          ...input,
          columns: ["amount", "id"],
          sql: {
            ...input.sql,
            text: "SELECT amount,id FROM sales WHERE tenant=:tenant",
          },
        },
        { expectedVersion: 1 },
      );
      const dash = await admin.createDashboard({
        title: "Detail",
        charts: [
          {
            id: "details",
            title: "Details",
            type: "table",
            query: { datasetId: ds.id, dimensions: ["id", "amount"] },
          },
        ],
      });
      await assert.rejects(
        admin.restoreAssetVersion("dataset", ds.id, 1, { expectedVersion: 2 }),
      );
      await assert.rejects(
        admin.restoreAssetVersion("dataset", ds.id, 1, {
          expectedVersion: 2,
          validation,
        }),
        denied("DATASET_IN_USE"),
      );
      assert.equal((await admin.getAssetRevision("dataset", ds.id)).version, 2);
      await admin.deleteDashboard(dash.id);
      await admin.restoreAssetVersion("dataset", ds.id, 1, {
        expectedVersion: 2,
        validation,
      });
      const response = await admin.query({
        datasetId: ds.id,
        metrics: [{ op: "sum", field: "amount", as: "total" }],
        identity: validation.identity,
      });
      assert.equal(response.rows[0].total, 7);
      const snapshot = await readMetadataSnapshot(join(dir, "state"));
      assert.equal(
        JSON.stringify(snapshot.assetHistory).includes(
          "history-private-tenant",
        ),
        false,
      );
      assert.equal(
        JSON.stringify(snapshot.assetHistory).includes('"validation"'),
        false,
      );
      db.exec("ALTER TABLE sales RENAME COLUMN amount TO missing");
      await assert.rejects(
        admin.restoreAssetVersion("dataset", ds.id, 2, {
          expectedVersion: 3,
          validation,
        }),
      );
      assert.equal((await admin.getAssetRevision("dataset", ds.id)).version, 3);
    } finally {
      db.close();
      server.close();
      await once(server, "close");
      await rm(dir, { recursive: true, force: true });
    }
  },
);
