import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import Database from "better-sqlite3";
import { createClient, ApiError } from "@flash_board/client";
import { createServer } from "../apps/server/src/index.js";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";
import { databaseSignal } from "../apps/server/src/data/execution-context.js";
import type { DataExecutor } from "../apps/server/src/data/executor.js";

async function until<T>(read: () => Promise<T>, done: (x: T) => boolean) {
  for (let i = 0; i < 300; i++) {
    const x = await read();
    if (done(x)) return x;
    await delay(10);
  }
  throw new Error("Expected runtime state was not observed");
}
async function fixture(t: import("node:test").TestContext, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), "fb-runtime-"));
  const file = join(dir, "source.db");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE sales(amount INT, tenant TEXT); INSERT INTO sales VALUES(7,'a'),(99,'b')",
  );
  db.close();
  const sqlite = new SQLiteExecutor();
  let blocked = false,
    fail = false,
    entered = 0;
  let stallAfterResult = 0;
  const gates: (() => void)[] = [];
  const executor: DataExecutor = {
    validateConnection: (...args) => sqlite.validateConnection(...args),
    validateQuery: (...args) => sqlite.validateQuery(...args),
    test: (...args) => sqlite.test(...args),
    catalog: (...args) => sqlite.catalog(...args),
    execute: async (...args) => {
      entered++;
      if (blocked)
        await new Promise<void>((resolve) => {
          const signal = databaseSignal();
          const finish = () => {
            signal?.removeEventListener("abort", finish);
            resolve();
          };
          gates.push(finish);
          signal?.addEventListener("abort", finish, { once: true });
          if (signal?.aborted) finish();
        });
      databaseSignal()?.throwIfAborted();
      if (fail) throw new Error("private-driver-secret");
      const result = await sqlite.execute(...args);
      if (stallAfterResult) {
        // Simulate synchronous work after the driver settles. The next
        // admission runs before the overdue timer callback can be delivered.
        Atomics.wait(
          new Int32Array(new SharedArrayBuffer(4)),
          0,
          0,
          stallAfterResult,
        );
        stallAfterResult = 0;
      }
      return result;
    },
  };
  const secret = "runtime-integration-admin-private-token";
  const server = await createServer(
    {
      dataDir: join(dir, "state"),
      adminToken: secret,
      tokenSecret: secret,
      connectionKey: Buffer.alloc(32, 5).toString("base64"),
      port: 0,
      queryConcurrency: 2,
      queryIdentityConcurrency: 1,
      queryQueueTimeoutMs: 2000,
      ...extra,
    },
    { executor },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const admin = createClient({ baseUrl, token: secret });
  t.after(async () => {
    gates.forEach((g) => g());
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await until(
      async () =>
        access(join(dir, "state", ".writer-lock")).then(
          () => false,
          () => true,
        ),
      Boolean,
    );
    await rm(dir, { recursive: true, force: true });
  });
  const conn = await admin.createConnection({
    name: "runtime",
    connectionString: `sqlite://${file}`,
  });
  const ds = await admin.createDataset({
    name: "sales",
    connectionId: conn.id,
    schema: "main",
    table: "sales",
    columns: ["amount", "tenant"],
  });
  const query = {
    datasetId: ds.id,
    metrics: [{ field: "amount", op: "sum" as const, as: "total" }],
  };
  const dashboard = await admin.createDashboard({
    title: "Runtime",
    charts: [{ id: "revenue", title: "Revenue", type: "metric", query }],
  });
  const service = async (expiresIn = 60) => {
    const grant = await admin.createServiceCredential({
      name: "runtime",
      scopes: ["queries:execute"],
      connectionIds: [conn.id],
      expiresIn,
    });
    return { grant, client: createClient({ baseUrl, token: grant.token }) };
  };
  return {
    admin,
    baseUrl,
    query,
    dashboard,
    service,
    block: () => {
      blocked = true;
    },
    allowNewQueries: () => {
      blocked = false;
    },
    fail: () => {
      fail = true;
    },
    release: () => {
      blocked = false;
      gates.splice(0).forEach((g) => g());
    },
    entered: () => entered,
    stallAfterNextResult: (ms: number) => {
      stallAfterResult = ms;
    },
  };
}
const error = async (promise: Promise<unknown>) => {
  try {
    await promise;
    assert.fail("expected failure");
  } catch (e) {
    assert.ok(e instanceof ApiError);
    return e;
  }
};

test("runtime API connects queue, cancellation, failure and audit IDs while isolating service identities", async (t) => {
  const f = await fixture(t),
    a = await f.service(),
    b = await f.service();
  f.block();
  const first = error(a.client.query(f.query));
  const running = (
    await until(
      () => a.client.listRuns(),
      (x) => x.runs.some((r) => r.status === "running"),
    )
  ).runs[0]!;
  const second = a.client.query(f.query);
  const queued = (
    await until(
      () => a.client.listRuns(),
      (x) => x.runs.some((r) => r.status === "queued"),
    )
  ).runs.find((r) => r.status === "queued")!;
  assert.equal((await b.client.listRuns()).runs.length, 0);
  assert.equal(
    (await error(b.client.cancelRun(running.requestId))).code,
    "NOT_FOUND",
  );
  await a.client.cancelRun(running.requestId);
  const cancelled = await first;
  assert.equal(cancelled.code, "QUERY_CANCELLED");
  assert.equal(cancelled.requestId, running.requestId);
  await until(
    () => a.client.getRun(queued.requestId),
    (x) => x.status === "running",
  );
  f.release();
  const result = await second;
  assert.equal(result.execution?.requestId, queued.requestId);
  assert.ok(result.execution!.queueMs > 0);
  assert.equal((await a.client.getRun(running.requestId)).status, "cancelled");
  const audit = await f.admin.listAudit();
  assert.ok(JSON.stringify(audit).includes(running.requestId));
  f.fail();
  const failure = await error(b.client.query(f.query));
  assert.equal(failure.code, "DATABASE_ERROR");
  assert.ok(failure.requestId);
  const run = await b.client.getRun(failure.requestId!);
  assert.equal(run.status, "failed");
  assert.equal(run.errorCode, "DATABASE_ERROR");
  assert.doesNotMatch(
    JSON.stringify(await f.admin.listRuns()),
    /private-driver|amount|tenant|sqlite|secret/,
  );
});

test("queued cancellation never invokes executor and revoked queued credential is rechecked before dispatch", async (t) => {
  const f = await fixture(t),
    a = await f.service();
  f.block();
  const first = a.client.query(f.query);
  await until(
    () => a.client.listRuns(),
    (x) => x.runs.some((r) => r.status === "running"),
  );
  const next = error(a.client.query(f.query));
  const queued = (
    await until(
      () => a.client.listRuns(),
      (x) => x.runs.some((r) => r.status === "queued"),
    )
  ).runs[0]!;
  await a.client.cancelRun(queued.requestId);
  assert.equal((await next).code, "QUERY_CANCELLED");
  assert.equal(f.entered(), 1);
  const revoked = error(a.client.query(f.query));
  await until(
    () => a.client.listRuns(),
    (x) => x.runs.some((r) => r.status === "queued"),
  );
  await f.admin.revokeServiceCredential(a.grant.credential.id);
  const firstError = error(first);
  f.release();
  assert.equal((await revoked).status, 401);
  await firstError;
  assert.equal(f.entered(), 1);
});

test("signed embed quota survives session renewal, keeps diagnostics private and rejects excess requests with request ID", async (t) => {
  const f = await fixture(t, { queryRequestsPerMinute: 3 });
  const embed = async (key: string, expiresIn = 60) => {
    const session = await f.admin.createEmbed(f.dashboard.id, {
      allowedOrigins: ["https://app.test"],
      rowFilters: [{ field: "tenant", op: "eq", value: "a" }],
      quotaKey: key,
      expiresIn,
    });
    return createClient({
      baseUrl: f.baseUrl,
      token: session.token,
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: { ...init?.headers, Origin: "https://app.test" },
        }),
    });
  };
  const a = await embed("trusted-tenant-a"),
    renewal = await embed("trusted-tenant-a", 61),
    b = await embed("trusted-tenant-b");
  const result = await a.queryChart(f.dashboard.id, "revenue");
  assert.equal(Number(result.rows[0]!.total), 7);
  assert.equal((await renewal.listRuns(f.dashboard.id)).runs.length, 0);
  assert.equal(
    (await error(renewal.getRun(result.execution!.requestId, f.dashboard.id)))
      .code,
    "NOT_FOUND",
  );
  await renewal.queryChart(f.dashboard.id, "revenue");
  await a.queryChart(f.dashboard.id, "revenue");
  const limited = await error(renewal.queryChart(f.dashboard.id, "revenue"));
  assert.equal(limited.code, "IDENTITY_QUOTA_EXCEEDED");
  assert.ok(limited.requestId);
  assert.equal(
    (await renewal.getRun(limited.requestId!, f.dashboard.id)).status,
    "rejected",
  );
  assert.equal(
    Number((await b.queryChart(f.dashboard.id, "revenue")).rows[0]!.total),
    7,
  );
  assert.equal((await error(a.listRuns())).status, 403);
  assert.doesNotMatch(
    JSON.stringify(await f.admin.listRuns()),
    /trusted-tenant|rowFilters|identity|token/,
  );
});

test("SDK AbortSignal disconnect cancels server execution; subsequent work recovers", async (t) => {
  const f = await fixture(t),
    a = await f.service();
  f.block();
  const controller = new AbortController();
  const pending = error(a.client.query(f.query, { signal: controller.signal }));
  const run = (
    await until(
      () => a.client.listRuns(),
      (x) => x.runs.some((r) => r.status === "running"),
    )
  ).runs[0]!;
  controller.abort();
  assert.equal((await pending).code, "REQUEST_CANCELLED");
  const cancelled = await until(
    () => a.client.getRun(run.requestId),
    (x) => x.status === "cancelled",
  );
  assert.equal(cancelled.cancellationReason, "disconnect");
  assert.equal((await f.admin.listRuns()).summary?.disconnect, 1);
  f.release();
  assert.equal(Number((await a.client.query(f.query)).rows[0]!.total), 106);
});

test("revoking a login rejects queued queries before dispatch and discards an in-flight result", async (t) => {
  const f = await fixture(t);
  const session = await f.admin.createEmbed(f.dashboard.id, {
    allowedOrigins: ["https://app.test"],
    accessKey: "opaque-login",
    quotaKey: "tenant-a",
  });
  const viewer = createClient({
    baseUrl: f.baseUrl,
    token: session.token,
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        headers: { ...init?.headers, Origin: "https://app.test" },
      }),
  });
  f.block();
  const first = error(viewer.queryChart(f.dashboard.id, "revenue"));
  await until(
    () => f.admin.listRuns(),
    (x) => x.runs.some((r) => r.status === "running"),
  );
  const queued = error(viewer.queryChart(f.dashboard.id, "revenue"));
  await until(
    () => f.admin.listRuns(),
    (x) => x.runs.some((r) => r.status === "queued"),
  );
  await f.admin.revokeEmbedSessions(f.dashboard.id, {
    accessKey: "opaque-login",
  });
  f.release();
  assert.equal((await first).status, 403);
  assert.equal((await queued).status, 403);
  assert.equal(
    f.entered(),
    1,
    "revoked queued session must not reach the driver",
  );
});

test("failed chart controls retain the same actionable code in the response and run diagnostics", async (t) => {
  const f = await fixture(t);
  const cases = [
    [
      "INVALID_DRILL",
      () =>
        f.admin.queryChart(f.dashboard.id, "revenue", [], {
          drill: { values: ["a"] },
        }),
    ],
    [
      "INVALID_DATE_FILTER",
      () =>
        f.admin.queryChart(f.dashboard.id, "revenue", [], {
          dateFilters: { unknown: null },
        }),
    ],
    [
      "INVALID_FILTER",
      () =>
        f.admin.queryChart(f.dashboard.id, "revenue", [
          { field: "unknown", op: "eq", value: "a" },
        ]),
    ],
  ] as const;
  for (const [code, query] of cases) {
    const failed = await error(query());
    assert.equal(failed.code, code);
    assert.ok(failed.requestId);
    const run = await f.admin.getRun(failed.requestId!);
    assert.equal(run.status, "failed");
    assert.equal(run.errorCode, failed.code);
  }
  assert.equal(f.entered(), 0, "invalid controls never reach the data source");
});

test("G11: a saturated embed cannot borrow another identity's capacity", async (t) => {
  const f = await fixture(t, {
    queryConcurrency: 8,
    queryIdentityConcurrency: 4,
    queryQueueLimit: 32,
    queryIdentityQueueLimit: 16,
    queryQueueTimeoutMs: 30000,
    queryRequestsPerMinute: 200,
  });
  const id = f.dashboard.id;
  const viewer = async (tenant: string) => {
    const origin = "https://app.test";
    const session = await f.admin.createEmbed(id, {
      allowedOrigins: [origin],
      rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
      quotaKey: "tenant-" + tenant,
      expiresIn: 300,
    });
    return createClient({
      baseUrl: f.baseUrl,
      token: session.token,
      fetch: (url, init) =>
        fetch(url, { ...init, headers: { ...init?.headers, Origin: origin } }),
    });
  };
  const a = await viewer("a"),
    b = await viewer("b");
  const initial = (await f.admin.listRuns()).summary!;
  f.block();
  const blocked = Array.from({ length: 20 }, () =>
    error(a.queryChart(id, "revenue")),
  );
  const page = await until(
    () => a.listRuns(id),
    (page) =>
      page.runs.filter((r) => r.status === "queued").length === 16 &&
      page.runs.filter((r) => r.status === "running").length === 4,
  );
  const rejected = await error(a.queryChart(id, "revenue"));
  assert.equal(rejected.status, 429);
  assert.equal(rejected.code, "QUERY_QUEUE_FULL");
  assert.equal(page.summary, undefined);
  const summary = (await f.admin.listRuns()).summary!;
  assert.deepEqual(
    [summary.active, summary.queued, summary.rejected],
    [4, 16, 1],
  );
  f.allowNewQueries();
  const results = await Promise.all(
    Array.from({ length: 4 }, () => b.queryChart(id, "revenue")),
  );
  assert.deepEqual(
    results.map((r) => Number(r.rows[0]!.total)),
    [99, 99, 99, 99],
  );
  assert.equal(
    (await a.listRuns(id)).runs.filter((r) => r.status === "running").length,
    4,
  );
  for (const state of ["queued", "running"]) {
    await Promise.all(
      page.runs
        .filter((r) => r.status === state)
        .map((r) => a.cancelRun(r.requestId, id)),
    );
  }
  const errors = await Promise.all(blocked);
  assert.equal(errors.length, 20);
  for (const e of errors) assert.equal(e.code, "QUERY_CANCELLED");
  const drained = (await f.admin.listRuns()).summary!;
  assert.deepEqual(
    [
      drained.active,
      drained.queued,
      drained.completed - initial.completed,
      drained.cancelled,
      drained.rejected,
    ],
    [0, 0, 4, 20, 1],
  );
  assert.equal(Number((await a.queryChart(id, "revenue")).rows[0]!.total), 7);
});

test("G11: the same credential recovers exactly at the minute boundary", async (t) => {
  const f = await fixture(t, { queryRequestsPerMinute: 2 });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const a = await f.service(300);
  await a.client.query(f.query);
  await a.client.query(f.query);
  const limited = await error(a.client.query(f.query));
  assert.equal(limited.code, "IDENTITY_QUOTA_EXCEEDED");
  assert.equal(limited.status, 429);
  now += 60000;
  assert.equal(Number((await a.client.query(f.query)).rows[0]!.total), 106);
  assert.equal((await f.admin.listRuns()).summary?.rateLimited, 1);
});

test("G11: overdue HTTP chart waits end as a traceable 429 before the next database call", async (t) => {
  const f = await fixture(t, { queryQueueTimeoutMs: 500 });
  const origin = f.baseUrl;
  const { token } = await f.admin.createEmbed(f.dashboard.id, {
    allowedOrigins: [origin],
    expiresIn: 300,
  });
  const viewer = createClient({
    baseUrl: f.baseUrl,
    token,
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        headers: {
          ...Object.fromEntries(new Headers(init?.headers)),
          Origin: origin,
        },
      }),
  });
  const chart = () => viewer.queryChart(f.dashboard.id, "revenue");
  const initial = await f.admin.listRuns();
  f.block();
  const first = chart();
  await until(
    async () => f.entered(),
    (n) => n > 0,
  );
  const calls = f.entered();
  const result = chart().catch((e) => e);
  const page = await until(
    () => viewer.listRuns(f.dashboard.id),
    (p) => p.runs.some((run) => run.status === "queued"),
  );
  const queued = page.runs.find((run) => run.status === "queued")!;
  f.stallAfterNextResult(550);
  f.release();
  await first;
  const failure = await result;
  assert.ok(failure instanceof ApiError);
  assert.equal(failure.status, 429);
  assert.equal(failure.code, "QUERY_QUEUE_TIMEOUT");
  assert.equal(failure.requestId, queued.requestId);
  assert.equal(f.entered(), calls);
  const run = await viewer.getRun(queued.requestId, f.dashboard.id);
  assert.equal(run.status, "rejected");
  assert.equal(run.errorCode, failure.code);
  assert.ok(run.queueMs >= 500);
  assert.equal(run.executionMs, 0);
  assert.equal(run.startedAt, undefined);
  await viewer.cancelRun(queued.requestId, f.dashboard.id);
  const { summary } = await f.admin.listRuns();
  assert.equal(summary!.queueTimeout - initial.summary!.queueTimeout, 1);
  assert.equal(summary!.rejected - initial.summary!.rejected, 1);
  assert.equal(summary!.cancelled, initial.summary!.cancelled);
  assert.equal(summary!.active + summary!.queued, 0);
  assert.equal((await chart()).rows[0].total, 106);
});
