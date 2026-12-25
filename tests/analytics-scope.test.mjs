import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../apps/server/dist/index.js";
import { createClient } from "@flash_board/client";
import { createViewerClient } from "@flash_board/client/viewer";
import { databaseSignal } from "../apps/server/dist/data/execution-context.js";
import { setTimeout as delay } from "node:timers/promises";
import { SQLiteExecutor } from "../apps/server/dist/data/sqlite.js";

test("G07 only the explicitly signed metric surface can reach the database", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fb-scope-"));
  const file = join(dir, "orders.db");
  const db = new Database(file);
  db.exec(`CREATE TABLE sales(id integer, tenant text,country text,amount integer,day text);
 INSERT INTO sales VALUES(1,'alpha','US',3000,'2026-03-10'),(2,'alpha','CN',2400,'2026-03-10'),(3,'beta','US',99999,'2026-03-10')`);
  db.close();
  const executor = new SQLiteExecutor();
  const raw = executor.executeStatement.bind(executor);
  let calls = 0;
  executor.executeStatement = (...args) => {
    calls++;
    return raw(...args);
  };
  const origin = "https://app.example",
    adminToken = randomBytes(32).toString("hex");
  const server = await createServer(
    {
      dataDir: dir,
      port: 0,
      queryRequestsPerMinute: 4,
      queryIdentityConcurrency: 1,
      publicAppUrl: origin,
      adminToken,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
    },
    { executor },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  });
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const admin = createClient({ baseUrl, token: adminToken });
  const con = await admin.createConnection({
    name: "Orders",
    connectionString: "sqlite://" + file,
  });
  const dataset = await admin.createDataset({
    name: "Orders",
    connectionId: con.id,
    schema: "main",
    table: "sales",
    columns: ["id", "tenant", "country", "amount", "day"],
  });
  const view = await admin.createSemanticView({
    name: "Orders",
    datasetId: dataset.id,
    grain: { kind: "rows", keys: ["id"] },
    dimensions: [
      { field: "country", type: "string", label: "Country" },
      { field: "tenant", type: "string", label: "Secret tenant" },
      { field: "day", type: "date", label: "Report date" },
    ],
    time: { field: "day", timezone: "UTC", grains: ["month", "day"] },
    metrics: [
      {
        kind: "aggregate",
        id: "revenue",
        label: "Revenue",
        op: "sum",
        field: "amount",
      },
      {
        kind: "aggregate",
        id: "private_count",
        label: "Private count",
        op: "count",
      },
    ],
  });
  const analytics = {
    viewId: view.id,
    metrics: ["revenue"],
    dimensions: ["country"],
    filters: ["country"],
    grains: ["month"],
  };
  const permissions = {
    analytics,
    filters: true,
    comparison: true,
    explain: true,
  };
  const { id } = await admin.createDashboard({
    title: "Sales",
    permissions,
    charts: [
      {
        id: "sales",
        title: "Sales",
        type: "metric",
        y: "revenue",
        query: {
          datasetId: dataset.id,
          semantic: { viewId: view.id, metrics: ["revenue"] },
        },
      },
    ],
  });
  const issue = async (grant, quotaKey = "shared", make = createClient) => {
    const session = await admin.createEmbed(id, {
      allowedOrigins: [origin],
      quotaKey,
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      permissions: grant,
    });
    return make({
      baseUrl,
      token: session.token,
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init.headers)),
            Origin: origin,
          },
        }),
    });
  };
  const viewer = await issue(permissions);
  const light = await issue(permissions, "light", createViewerClient);
  const query = { viewId: view.id, metrics: ["revenue"] };
  const catalog = await viewer.analyticsCatalog(id);
  assert.deepEqual(
    catalog.metrics.map((m) => m.id),
    ["revenue"],
  );
  assert.doesNotMatch(JSON.stringify(catalog), /tenant|amount|private_count/);
  const initial = await viewer.queryAnalytics(id, query);
  assert.equal(initial.rows[0].revenue, 5400);
  assert.equal(initial.exportCsv, false);
  assert.deepEqual((await light.queryAnalytics(id, query)).rows, initial.rows);
  const grouped = await viewer.queryAnalytics(id, {
    ...query,
    dimensions: ["country"],
    orderBy: [{ field: "country", direction: "asc" }],
  });
  assert.deepEqual(grouped.rows, [
    { country: "CN", revenue: 2400 },
    { country: "US", revenue: 3000 },
  ]);
  const selected = await viewer.queryAnalytics(id, {
    ...query,
    filters: [{ field: "country", op: "eq", value: "US" }],
    explain: true,
  });
  assert.equal(selected.rows[0].revenue, 3000);
  assert.doesNotMatch(
    JSON.stringify(selected.definition),
    /tenant|amount|private_count/,
  );
  assert.equal(selected.definition.metrics[0].label, "Revenue");
  assert.ok(calls > 0);
  const old = await issue(undefined);
  const before = calls;
  await assert.rejects(old.analyticsCatalog(id), { status: 403 });
  await assert.rejects(old.queryAnalytics(id, query), { status: 403 });
  for (const patch of [
    { viewId: "other" },
    { metrics: ["private_count"] },
    { dimensions: ["tenant"] },
    { filters: [{ field: "tenant", op: "eq", value: "alpha" }] },
    { orderBy: [{ field: "tenant", direction: "asc" }] },
    { grain: "day" },
    { range: { kind: "absolute", start: "2026-03-01", end: "2026-03-31" } },
    { sql: "SELECT 1" },
    { datasetId: dataset.id },
    { identity: { tenant: "beta" } },
    { parameters: {} },
  ]) {
    await assert.rejects(
      viewer.queryAnalytics(id, { ...query, ...patch }),
      (e) => [400, 403].includes(e.status) && !e.message.includes("tenant"),
    );
  }
  await assert.rejects(
    light.queryAnalytics(id, { ...query, dimensions: ["tenant"] }),
    { status: 403 },
  );
  assert.equal(calls, before);
  const renewed = await issue(permissions);
  assert.equal((await renewed.queryChart(id, "sales")).rows[0].revenue, 5400);
  await assert.rejects(viewer.queryAnalytics(id, query), {
    code: "IDENTITY_QUOTA_EXCEEDED",
  });
  const separate = await issue(permissions, "separate");
  assert.equal(
    (await separate.queryAnalytics(id, query)).rows[0].revenue,
    5400,
  );
  const month = await separate.queryAnalytics(id, { ...query, grain: "month" });
  assert.equal(month.rows[0].revenue, 5400);
  const limited = await issue(
    {
      analytics: {
        ...analytics,
        metrics: ["revenue", "private_count"],
        dimensions: [],
        grains: [],
      },
    },
    "no-filters",
  );
  const allowed = await limited.analyticsCatalog(id);
  assert.deepEqual(allowed.filters, []);
  assert.deepEqual(allowed.dimensions, []);
  assert.deepEqual(
    allowed.metrics.map((m) => m.id),
    ["revenue"],
  );
  await assert.rejects(
    limited.queryAnalytics(id, { ...query, explain: true }),
    { status: 403 },
  );
  const original = executor.execute.bind(executor);
  const entered = Promise.withResolvers();
  executor.execute = async (...args) => {
    const signal = databaseSignal();
    entered.resolve();
    await delay(5000, undefined, { signal });
    return original(...args);
  };
  const abort = new AbortController();
  const active = assert.rejects(
    separate.queryAnalytics(id, query, { signal: abort.signal }),
    { code: "REQUEST_CANCELLED" },
  );
  await entered.promise;
  const queued = separate.queryChart(id, "sales");
  try {
    let seen = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const { runs } = await separate.listRuns(id);
      if (
        runs.some((r) => r.status === "queued") &&
        runs.some((r) => r.status === "running")
      ) {
        seen = true;
        break;
      }
      await delay(10);
    }
    assert.equal(seen, true);
  } finally {
    executor.execute = original;
    abort.abort();
    await active;
  }
  assert.equal((await queued).rows[0].revenue, 5400);
  assert.ok(
    (await separate.listRuns(id)).runs.some((r) => r.status === "cancelled"),
  );
});
