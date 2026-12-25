import { sqlTestRuntime, fileSourceUri } from "./sql-test-runtime.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer } from "../apps/server/src/index.js";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import {
  createClient,
  ApiError,
  type SemanticViewInput,
} from "@flash_board/client";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";
const denied = (code: string) => (error: unknown) =>
  error instanceof ApiError && error.code === code;
const run = promisify(execFile);

for (const engine of ["sqlite", "duckdb", "postgres"] as const)
  test(
    `${engine}: actual grain checks detect duplicates/NULL and retain identity, scope, CLI and all 30 keys`,
    {
      skip:
        !process.env.SQL_PYTHON ||
        (engine === "postgres" && !process.env.TEST_DATABASE_URL),
    },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-grain-"));
      const path = join(dir, `source.${engine}`);
      const setup =
        "CREATE TABLE orders(id INTEGER, tenant TEXT, country TEXT, amount INTEGER, status TEXT); INSERT INTO orders VALUES (1,'alpha','US',10,'paid'),(2,'alpha','US',20,'paid'),(1,'beta','CN',90,'paid'),(2,'alpha','US',999,'refunded'),(NULL,'nullable','US',5,'paid'),(1,'duplicate','US',1,'paid'),(1,'duplicate','US',2,'paid')";
      if (engine === "sqlite") {
        const db = new Database(path);
        db.exec(setup);
        db.close();
      }
      if (engine === "duckdb") {
        const db = await DuckDBInstance.create(path);
        const c = await db.connect();
        await c.run(setup);
        c.closeSync();
        db.closeSync();
      }
      const config = {
        dataDir: join(dir, "state"),
        metadataBackend: "sqlite" as const,
        port: 0,
        sqlPython: process.env.SQL_PYTHON,
        ...sqlTestRuntime(),
        adminToken: "grain-private-admin-fixture-token",
        tokenSecret: "grain-private-signing-fixture-token",
        connectionKey: Buffer.alloc(32, 8).toString("base64"),
      };
      const server = await createServer(config);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const admin = createClient({ baseUrl, token: config.adminToken });
      try {
        const uri =
          engine === "postgres"
            ? process.env.TEST_DATABASE_URL!
            : fileSourceUri(engine, path);
        const connection = await admin.createConnection({
          name: engine,
          connectionString: uri,
        });
        const source =
          engine === "postgres"
            ? "SELECT id, tenant_id AS tenant, country, revenue AS amount, 'paid' AS status FROM public.sales WHERE tenant_id=:tenant AND revenue>=:minimum"
            : "SELECT * FROM orders WHERE tenant=:tenant AND amount>=:minimum";
        const validation = {
          values: { minimum: 0 },
          identity: { tenant: "alpha" },
        };
        const definition = {
          name: "Orders",
          connectionId: connection.id,
          columns: ["id", "tenant", "country", "amount", "status"],
          sql: {
            text: source,
            parameters: [
              {
                name: "tenant",
                type: "string" as const,
                source: "identity" as const,
              },
              {
                name: "minimum",
                type: "number" as const,
                source: "user" as const,
              },
            ],
          },
          validation,
        };
        const dataset = await admin.createDataset(definition);
        const input: SemanticViewInput = {
          name: "Orders",
          datasetId: dataset.id,
          grain: { kind: "rows", keys: ["tenant", "id"] },
          dimensions: [{ field: "country", label: "Country", type: "string" }],
          metrics: [
            {
              id: "amount",
              label: "Amount",
              kind: "aggregate",
              op: "sum",
              field: "amount",
            },
          ],
          where: { field: "status", op: "eq", value: "paid" },
        };
        const view = await admin.createSemanticView(input);
        const checked = await admin.checkSemanticView(view.id, validation);
        assert.equal(checked.status, "valid");
        assert.equal(checked.sourceRows, engine === "postgres" ? "4" : "2");
        assert.equal(checked.nullKeyRows, "0");
        assert.equal(checked.duplicateKeyFound, false);
        assert.equal(checked.persisted, false);
        assert.equal(checked.consistency, "single-statement");
        assert.deepEqual(checked.context, {
          mode: "author-simulation",
          userParameterNames: ["minimum"],
          identityParameterNames: ["tenant"],
          fixedViewFilter: true,
        });
        assert.ok(!JSON.stringify(checked).includes('"alpha"'));
        assert.equal(
          (
            await admin.checkSemanticView(view.id, {
              ...validation,
              identity: { tenant: "missing" },
            })
          ).status,
          "empty",
        );
        await assert.rejects(
          admin.checkSemanticView(view.id, { values: { minimum: 0 } }),
          denied("SQL_PARAMETER_REQUIRED"),
        );
        const wrong = await admin.createSemanticView({
          ...input,
          grain: { kind: "rows", keys: ["country"] },
        });
        const duplicate = await admin.checkSemanticView(wrong.id, validation);
        assert.equal(duplicate.status, "invalid");
        assert.equal(duplicate.duplicateKeyFound, true);
        if (engine !== "postgres") {
          const nulls = await admin.checkSemanticView(view.id, {
            ...validation,
            identity: { tenant: "nullable" },
          });
          assert.equal(nulls.status, "invalid");
          assert.equal(nulls.nullKeyRows, "1");
          assert.equal(nulls.duplicateKeyFound, false);
          const duplicates = await admin.checkSemanticView(view.id, {
            ...validation,
            identity: { tenant: "duplicate" },
          });
          assert.equal(duplicates.status, "invalid");
          assert.equal(duplicates.duplicateKeyFound, true);
          const physical = await admin.createDataset({
            name: "Physical",
            connectionId: connection.id,
            schema: "main",
            table: "orders",
            columns: definition.columns,
          });
          const physicalView = await admin.createSemanticView({
            ...input,
            datasetId: physical.id,
            where: { field: "country", op: "eq", value: "CN" },
          });
          assert.equal(
            (await admin.checkSemanticView(physicalView.id)).status,
            "valid",
          );
          await assert.rejects(
            admin.checkSemanticView(physicalView.id, validation),
            denied("SQL_PARAMETER_SOURCE"),
          );
        }
        // Full supported grain width and aliases colliding with generated summary names.
        const keys = Array.from({ length: 30 }, (_, i) => `k${i}`);
        const wide = await admin.createDataset({
          ...definition,
          columns: [...keys, "amount", "flashboard_grain_rows"],
          sql: {
            ...definition.sql,
            text: `SELECT ${keys.map((k) => `id AS ${k}`).join(",")}, amount, id AS flashboard_grain_rows FROM (${source}) AS scoped`,
          },
        });
        const wideView = await admin.createSemanticView({
          ...input,
          datasetId: wide.id,
          grain: { kind: "rows", keys },
          dimensions: keys.map((field) => ({
            field,
            label: field,
            type: "number" as const,
          })),
          where: undefined,
        });
        // Original SQLite/DuckDB source includes an additional refunded row, so its ID repeats.
        assert.equal(
          (await admin.checkSemanticView(wideView.id, validation)).status,
          engine === "postgres" ? "valid" : "invalid",
        );
        const readOnly = await admin.createServiceCredential({
          name: "Model reader",
          scopes: ["datasets:read"],
          connectionIds: [connection.id],
          expiresIn: 300,
        });
        await assert.rejects(
          createClient({ baseUrl, token: readOnly.token }).checkSemanticView(
            view.id,
            validation,
          ),
          denied("INSUFFICIENT_SCOPE"),
        );
        const modeler = await admin.createServiceCredential({
          name: "Model checker",
          scopes: ["datasets:read", "queries:execute"],
          connectionIds: [connection.id],
          expiresIn: 300,
        });
        assert.equal(
          (
            await createClient({
              baseUrl,
              token: modeler.token,
            }).checkSemanticView(view.id, validation)
          ).status,
          "valid",
        );
        const other = await admin.createConnection({
          name: "Other",
          connectionString: uri,
        });
        const otherCredential = await admin.createServiceCredential({
          name: "Other checker",
          scopes: ["datasets:read", "queries:execute"],
          connectionIds: [other.id],
          expiresIn: 300,
        });
        await assert.rejects(
          createClient({
            baseUrl,
            token: otherCredential.token,
          }).checkSemanticView(view.id, validation),
          denied("RESOURCE_FORBIDDEN"),
        );
        const dashboard = await admin.createDashboard({
          title: "Orders",
          charts: [
            {
              id: "a",
              title: "Amount",
              type: "metric",
              y: "amount",
              query: {
                datasetId: dataset.id,
                semantic: { viewId: view.id, metrics: ["amount"] },
                parameters: validation.values,
              },
            },
          ],
        });
        const embed = await admin.createEmbed(dashboard.id, {
          allowedOrigins: ["https://host.example"],
          identity: { [dataset.id]: validation.identity },
        });
        const viewer = createClient({
          baseUrl,
          token: embed.token,
          fetch: (url, options) =>
            fetch(url, {
              ...options,
              headers: { ...options?.headers, Origin: "https://host.example" },
            }),
        });
        await assert.rejects(
          viewer.checkSemanticView(view.id, validation),
          denied("FORBIDDEN"),
        );
        const file = join(dir, "context.json");
        await writeFile(file, JSON.stringify(validation), { mode: 0o600 });
        const output = await run(
          process.execPath,
          [
            join(process.cwd(), "packages/cli/dist/index.js"),
            "views",
            "check",
            view.id,
            file,
          ],
          {
            env: {
              ...process.env,
              FLASHBOARD_URL: baseUrl,
              FLASHBOARD_TOKEN: modeler.token,
              FLASHBOARD_ORIGIN: "",
            },
          },
        );
        assert.equal(JSON.parse(output.stdout).status, "valid");
        assert.ok(!output.stdout.includes('"alpha"'));
        assert.equal(
          (await admin.getAssetRevision("semanticView", view.id)).version,
          1,
        );
        const snapshot = await readMetadataSnapshot(config.dataDir);
        assert.ok(!JSON.stringify(snapshot).includes('"alpha"'));
      } finally {
        server.close();
        await once(server, "close");
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

test("real grain queries reject a concurrent definition update and credential revocation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-grain-race-"));
  const path = join(dir, "source.sqlite");
  const db = new Database(path);
  db.exec(
    "CREATE TABLE orders(id INTEGER, amount INTEGER); INSERT INTO orders VALUES(1,10),(2,20)",
  );
  db.close();
  let entered: (() => void) | undefined,
    release: (() => void) | undefined,
    barrier: Promise<void> | undefined;
  class HeldSQLite extends SQLiteExecutor {
    override async executeStatement(
      ...args: Parameters<SQLiteExecutor["executeStatement"]>
    ) {
      const result = await super.executeStatement(...args);
      if (barrier) {
        const held = barrier;
        barrier = undefined;
        entered!();
        await held;
      }
      return result;
    }
  }
  const server = await createServer(
    {
      dataDir: join(dir, "state"),
      port: 0,
      adminToken: "grain-race-administrator-private-token",
      tokenSecret: "grain-race-signature-private-token",
      connectionKey: Buffer.alloc(32, 3).toString("base64"),
    },
    { executor: new HeldSQLite() },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const admin = createClient({
    baseUrl,
    token: "grain-race-administrator-private-token",
  });
  const hold = () => {
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    return started;
  };
  try {
    const connection = await admin.createConnection({
      name: "SQLite",
      connectionString: `sqlite://${path}`,
    });
    const dataset = await admin.createDataset({
      name: "Orders",
      connectionId: connection.id,
      schema: "main",
      table: "orders",
      columns: ["id", "amount"],
    });
    const input: SemanticViewInput = {
      name: "Orders",
      datasetId: dataset.id,
      grain: { kind: "rows", keys: ["id"] },
      dimensions: [],
      metrics: [
        {
          id: "amount",
          label: "Amount",
          kind: "aggregate",
          op: "sum",
          field: "amount",
        },
      ],
    };
    const view = await admin.createSemanticView(input);
    const started = hold();
    const pending = admin.checkSemanticView(view.id);
    const rejected = assert.rejects(pending, denied("SEMANTIC_VIEW_CHANGED"));
    await started;
    await admin.updateSemanticView(
      view.id,
      { ...input, name: "Changed" },
      {
        expectedVersion: (await admin.getAssetRevision("semanticView", view.id))
          .version,
      },
    );
    release!();
    await rejected;
    const credential = await admin.createServiceCredential({
      name: "Checker",
      scopes: ["datasets:read", "queries:execute"],
      connectionIds: [connection.id],
      expiresIn: 300,
    });
    const startedAgain = hold();
    const revoked = createClient({
      baseUrl,
      token: credential.token,
    }).checkSemanticView(view.id);
    const deniedRevoked = assert.rejects(
      revoked,
      (e: unknown) => e instanceof ApiError && e.status === 401,
    );
    await startedAgain;
    await admin.revokeServiceCredential(credential.credential.id);
    release!();
    await deniedRevoked;
    assert.equal((await admin.checkSemanticView(view.id)).status, "valid");
  } finally {
    release?.();
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});
