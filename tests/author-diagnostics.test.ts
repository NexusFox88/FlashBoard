import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { createClient, ApiError } from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import {
  authorTrace,
  type AuthorTrace,
} from "../apps/server/src/data/author-diagnostics.js";
import { classifyFailure } from "../apps/server/src/data/failure.js";

test("author diagnostics execute real SQL without exposing values/rows to reports or viewers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-author-"));
  const file = join(dir, "data.db"),
    db = new Database(file);
  db.exec(
    "CREATE TABLE sales(amount INT, tenant TEXT); INSERT INTO sales VALUES (7,'private-tenant'), (99,'other')",
  );
  const secret = "author-diagnostic-admin-secret-32";
  const server = await createServer({
    dataDir: join(dir, "state"),
    port: 0,
    adminToken: secret,
    tokenSecret: secret,
    connectionKey: Buffer.alloc(32, 9).toString("base64"),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const admin = createClient({ baseUrl, token: secret });
  try {
    const connection = await admin.createConnection({
      name: "Sales",
      connectionString: `sqlite://${file}`,
    });
    const ds = await admin.createDataset({
      name: "Sales",
      connectionId: connection.id,
      schema: "main",
      table: "sales",
      columns: ["amount", "tenant"],
    });
    const query = {
      datasetId: ds.id,
      metrics: [{ field: "amount", op: "sum" as const, as: "total" }],
      filters: [
        { field: "tenant", op: "eq" as const, value: "private-tenant" },
      ],
    };
    const before = await admin.getAssetRevision("dataset", ds.id);
    await assert.rejects(
      admin.updateDataset(ds.id, {
        name: "Overwrite",
        connectionId: connection.id,
        schema: "main",
        table: "sales",
        columns: ["amount"],
      }),
      (e: unknown) =>
        e instanceof ApiError &&
        e.status === 428 &&
        e.code === "PRECONDITION_REQUIRED",
    );
    assert.deepEqual(await admin.getAssetRevision("dataset", ds.id), before);
    const dash = await admin.createDashboard({
      title: "Sales",
      charts: [{ id: "total", title: "Total", type: "metric", query }],
    });
    await assert.rejects(
      admin.updateDashboard(dash.id, {
        title: "Overwrite",
        charts: dash.charts,
      }),
      (e: unknown) => e instanceof ApiError && e.status === 428,
    );
    const model = {
      name: "Revenue",
      datasetId: ds.id,
      grain: { kind: "rows" as const, keys: ["tenant"] },
      dimensions: [
        { field: "tenant", type: "string" as const, label: "Tenant" },
      ],
      metrics: [
        {
          id: "revenue",
          label: "Revenue",
          kind: "aggregate" as const,
          op: "sum" as const,
          field: "amount",
        },
      ],
    };
    const view = await admin.createSemanticView(model);
    await assert.rejects(
      admin.updateSemanticView(view.id, model),
      (e: unknown) => e instanceof ApiError && e.status === 428,
    );
    const contenders = await Promise.allSettled(
      ["A", "B"].map((name) =>
        admin.updateSemanticView(
          view.id,
          { ...model, name },
          { expectedVersion: 1 },
        ),
      ),
    );
    assert.equal(contenders.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(
      (contenders.find((r) => r.status === "rejected") as PromiseRejectedResult)
        .reason.code,
      "REVISION_CONFLICT",
    );
    const good = await admin.diagnoseQuery(query);
    assert.equal(good.outcome, "completed");
    assert.equal(good.result?.rowCount, 1);
    assert.match(good.statements[0].sql, /SELECT/);
    assert.ok(good.statements[0].parameters.includes("string"));
    assert.doesNotMatch(
      JSON.stringify(good),
      /private-tenant|author-diagnostic-admin|data\.db|"rows"/,
    );
    assert.equal((await admin.getRun(good.requestId)).status, "completed");
    const invalid = await admin.diagnoseQuery({
      ...query,
      metrics: [{ field: "missing", op: "sum", as: "total" }],
    });
    assert.equal(invalid.outcome, "failed");
    assert.equal(invalid.statements.length, 0);
    const viewerGrant = await admin.createEmbed(dash.id, {
      allowedOrigins: ["https://viewer.example"],
    });
    const viewer = createClient({ baseUrl, token: viewerGrant.token });
    await assert.rejects(
      viewer.diagnoseQuery(query),
      (e: unknown) => e instanceof ApiError && e.status === 403,
    );
    const narrow = await admin.createServiceCredential({
      name: "Query only",
      scopes: ["queries:execute"],
      connectionIds: [connection.id],
      expiresIn: 60,
    });
    await assert.rejects(
      createClient({ baseUrl, token: narrow.token }).diagnoseQuery(query),
      (e: unknown) => e instanceof ApiError && e.code === "INSUFFICIENT_SCOPE",
    );
    const author = await admin.createServiceCredential({
      name: "Author",
      scopes: ["datasets:read", "queries:execute"],
      connectionIds: [connection.id],
      expiresIn: 60,
    });
    const client = createClient({ baseUrl, token: author.token });
    assert.equal((await client.diagnoseQuery(query)).outcome, "completed");
    const other = await admin.createConnection({
      name: "Other",
      connectionString: `sqlite://${file}`,
    });
    const hidden = await admin.createDataset({
      name: "Hidden",
      connectionId: other.id,
      schema: "main",
      table: "sales",
      columns: ["amount"],
    });
    await assert.rejects(
      client.diagnoseQuery({ ...query, datasetId: hidden.id }),
      (e: unknown) => e instanceof ApiError && e.code === "RESOURCE_FORBIDDEN",
    );
    db.exec("DROP TABLE sales");
    const failure = await client.diagnoseQuery(query);
    assert.equal(failure.outcome, "failed");
    assert.equal(failure.error?.code, "DATABASE_ERROR");
    assert.ok(failure.statements.length);
    assert.ok(failure.error?.nextAction);
    assert.equal((await client.getRun(failure.requestId)).status, "failed");
    assert.doesNotMatch(
      JSON.stringify(await admin.listRuns()),
      /SELECT|private-tenant/,
    );
  } finally {
    db.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("driver diagnostics whitelist codes and positions without copying exception text or causes", () => {
  const trace: AuthorTrace = { statements: [] };
  authorTrace.run(trace, () =>
    classifyFailure("postgres", {
      code: "42703",
      position: "12",
      message: "private-secret",
      detail: "private-value",
    }),
  );
  assert.deepEqual(trace.driver, {
    engine: "postgres",
    code: "42703",
    position: 12,
  });
  const unknown: AuthorTrace = { statements: [] };
  authorTrace.run(unknown, () =>
    classifyFailure("postgres", {
      code: "private-secret",
      position: "private-position",
    }),
  );
  assert.equal(unknown.driver, undefined);
});

test(
  "PostgreSQL SQL datasets report the executed statement and real SQLSTATE to authors",
  { skip: !process.env.TEST_DATABASE_URL || !process.env.SQL_PYTHON },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-author-pg-"));
    const secret = "author-pg-test-secret-32-characters";
    const server = await createServer({
      dataDir: dir,
      port: 0,
      adminToken: secret,
      tokenSecret: secret,
      connectionKey: Buffer.alloc(32, 2).toString("base64"),
      sqlPython: process.env.SQL_PYTHON,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const admin = createClient({
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      token: secret,
    });
    try {
      const c = await admin.createConnection({
        name: "Read-only fixture",
        connectionString: process.env.TEST_DATABASE_URL!,
      });
      const ds = await admin.createDataset({
        name: "Division",
        connectionId: c.id,
        columns: ["amount"],
        sql: {
          text: "SELECT 10 / :divisor AS amount",
          parameters: [{ name: "divisor", source: "user", type: "number" }],
        },
        validation: { values: { divisor: 1 } },
      });
      const report = await admin.diagnoseQuery({
        datasetId: ds.id,
        parameters: { divisor: 0 },
      });
      assert.equal(report.outcome, "failed");
      assert.equal(report.driver?.code, "22012");
      assert.equal(report.error?.reason, "invalid_query");
      assert.match(report.statements.at(-1)!.sql, /SELECT/);
      assert.equal(report.execution.status, "failed");
      const fixed = await admin.diagnoseQuery({
        datasetId: ds.id,
        parameters: { divisor: 2 },
      });
      assert.equal(fixed.outcome, "completed");
      assert.equal(fixed.result?.rowCount, 1);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
