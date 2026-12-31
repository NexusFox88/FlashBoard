import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createDashboard } from "@flash_board/sdk";
import { model } from "@flash_board/sdk/example";
const day = "2026-12-02";
const sql = `CREATE TABLE support_daily(workspace TEXT,day TEXT,channel TEXT,received INT,assessed INT,automated INT);
INSERT INTO support_daily VALUES ('one','2026-12-01','Discord',8,8,1),('one','2026-12-02','Slack',2,2,2),('one','2026-12-03','Widget',1,0,0),('two','2026-12-01','Secret',900,900,900);`;
function sqlite() {
  const db = new DatabaseSync(":memory:");
  db.exec(sql);
  const executed = [];
  const host = {
    authorize: (ctx) => (ctx?.allowed ? { workspace: ctx.id } : null),
    execute: async ({ text, values, signal }) => {
      signal.throwIfAborted();
      executed.push({ text, values });
      return db.prepare(text).all(...values);
    },
  };
  const config = {
    ...model,
    dialect: "sqlite",
    source: { ...model.source, schema: "main" },
  };
  return { config, db, host, executed, report: createDashboard(config, host) };
}
const ctx = { allowed: true, id: "one" };
const first = (r, i) => r.charts[i].data.rows[0];
const input = (field, value, op = "eq") => ({
  filters: [{ field, op, value }],
});
async function exercise(report) {
  const a = await report.run(ctx);
  assert.equal(Number(first(a, 0).tickets), 11);
  assert.equal(Number(first(a, 2).rate), 0.3);
  const picked = a.charts[4].data.rows[1].day;
  assert.equal(picked, day);
  assert.equal(
    Number(first(await report.run(ctx, input("day", picked)), 0).tickets),
    2,
  );
  assert.deepEqual(Object.keys(first(a, 2)), ["rate"]);
  assert.doesNotMatch(
    JSON.stringify(a),
    /Secret|workspace|support_daily|reviewed/,
  );
  const b = await report.run({ ...ctx, id: "two" });
  assert.equal(Number(first(b, 0).tickets), 900);
  assert.equal(
    Number(first(await report.run(ctx, input("day", day, "gte")), 0).tickets),
    3,
  );
  assert.equal(
    first(await report.run(ctx, input("channel", "Widget")), 2).rate,
    null,
  );
  assert.equal(
    Number(first(await report.run(ctx, input("channel", "Slack")), 2).rate),
    1,
  );
  const injection = await report.run(ctx, input("channel", "x' OR 1=1 --"));
  assert.equal(first(injection, 0).tickets, null);
}
test("SQLite host connection, cross filters, weighted ratio and tenant isolation", async () => {
  const { report, db, executed } = sqlite();
  await exercise(report);
  assert.ok(executed.every((s) => !s.text.includes("OR 1=1")));
  assert.equal(db.prepare("SELECT 1 AS alive").get().alive, 1);
  db.close();
});
test("reject invalid definitions before serving", () => {
  const { config, host, db } = sqlite();
  for (const change of [
    { scope: [] },
    { scope: ["unknown"] },
    { charts: [{ ...config.charts[0], metric: "unknown" }] },
    { metrics: [{ ...config.metrics[0], field: "secret" }] },
    { charts: [{ ...config.charts[0], limit: 1001 }] },
  ]) {
    assert.throws(() => createDashboard({ ...config, ...change }, host));
  }
  db.close();
});
test("fail closed before SQL on invalid inputs and revoked or incomplete scopes", async () => {
  const { report, executed, db } = sqlite();
  for (const body of [
    input("workspace", "two"),
    { sql: "SELECT 1" },
    { metrics: ["foo"] },
    input("day", "invalid"),
    input("channel", "foo", "neq"),
    input("channel", 42),
    { filters: [], scope: { workspace: "two" } },
  ]) {
    await assert.rejects(report.run(ctx, body), { status: 400 });
  }
  for (const actor of [
    null,
    {},
    { id: null, allowed: true },
    { id: "", allowed: true },
    { id: ["two"], allowed: true },
  ])
    await assert.rejects(report.run(actor), { status: 403 });
  assert.equal(executed.length, 0);
  db.close();
});
test("POST contract, request cap, revocation and sanitized driver errors", async () => {
  const { config, host, report, db } = sqlite();
  const req = (body = {}) =>
    new Request("https://example.org/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const response = await report.handle(req(), ctx);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(
    (await report.handle(req(), { ...ctx, allowed: false })).status,
    403,
  );
  assert.equal((await report.handle(req("x".repeat(16384)), ctx)).status, 413);
  assert.equal((await report.handle(new Request(req().url), ctx)).status, 405);
  const broken = createDashboard(config, {
    ...host,
    execute: async () => {
      throw Error("private driver error");
    },
  });
  assert.deepEqual(await (await broken.handle(req(), ctx)).json(), {
    error: "QUERY_FAILED",
  });
  db.close();
});
test("timeout and abort stop dispatching statements", async () => {
  const { host, config, db } = sqlite();
  let calls = 0;
  const delayed = createDashboard(
    { ...config, timeoutMs: 25 },
    {
      ...host,
      execute: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 100));
        return [];
      },
    },
  );
  await assert.rejects(delayed.run(ctx, {}, AbortSignal.abort()), {
    status: 408,
  });
  await assert.rejects(delayed.run(ctx), { status: 504 });
  assert.equal(calls, 1);
  db.close();
});
test(
  "PostgreSQL host transaction and pool stay owned by caller",
  { skip: !process.env.SDK_TEST_PG },
  async () => {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.SDK_TEST_PG });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        sql
          .replace("CREATE TABLE", "CREATE TEMP TABLE")
          .replace("day TEXT", "day DATE"),
      );
      const config = {
        ...model,
        source: { ...model.source, schema: "pg_temp" },
      };
      const report = createDashboard(config, {
        authorize: async (actor) => ({ workspace: actor.id }),
        execute: async ({ text, values }) =>
          (await client.query(text, values)).rows,
      });
      await exercise(report);
      assert.equal((await client.query("SELECT 1")).rowCount, 1);
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await pool.end();
    }
  },
);
test("require every host key, explicitly enable filters, discard extra driver columns", async () => {
  const { config, host, db, executed } = sqlite();
  const locked = {
    ...config,
    scope: ["workspace", "channel"],
    dimensions: config.dimensions.map((d) => ({ ...d, filterable: undefined })),
    charts: config.charts.slice(0, 3),
  };
  const bind = (authorize) =>
    createDashboard(locked, {
      ...host,
      authorize,
      execute: async (s) =>
        (await host.execute(s)).map((row) => ({ ...row, internal: "hidden" })),
    });
  await assert.rejects(bind(() => ({ workspace: "one" })).run(ctx), {
    status: 403,
  });
  await assert.rejects(
    bind(() => {
      throw Error("private");
    }).run(ctx),
    { status: 403 },
  );
  const allowed = bind(() => ({ workspace: "one", channel: "Slack" }));
  await assert.rejects(allowed.run(ctx, input("day", day)), { status: 400 });
  assert.equal(executed.length, 0);
  const data = await allowed.run(ctx);
  assert.equal(first(data, 0).tickets, 2);
  assert.doesNotMatch(JSON.stringify(data), /hidden/);
  db.close();
});

test("share eligible selects, separate limits and project each panel independently", async () => {
  const { config, host, db, executed } = sqlite();
  const [a, b, c, d, e] = config.charts;
  const charts = [
    a,
    d,
    b,
    e,
    c,
    { ...d, id: "second", metric: "rate" },
    { ...d, id: "smaller", limit: 1 },
    { ...a, id: "copy" },
  ];
  const result = await createDashboard({ ...config, charts }, host).run(ctx);
  assert.equal(executed.length, 4);
  assert.deepEqual(
    result.charts.map((p) => p.id),
    charts.map((p) => p.id),
  );
  for (let i = 0; i < charts.length; i++) {
    const single = await createDashboard(
      { ...config, charts: [charts[i]] },
      host,
    ).run(ctx);
    assert.deepEqual(result.charts[i], single.charts[0]);
  }
  db.close();
});
test("one requested page only, scoped filters, hard limits and membership recheck", async () => {
  const { config, host, db, executed } = sqlite();
  const chart = { ...config.charts[3], limit: 1 };
  const r = createDashboard(
    { ...config, charts: [config.charts[0], chart] },
    host,
  );
  const page = { chartId: chart.id, index: 1 };
  const result = await r.run(ctx, { page, ...input("day", day, "gte") });
  assert.equal(result.charts.length, 1);
  assert.equal(first(result, 0).channel, "Widget");
  assert.deepEqual(result.charts[0].page, {
    index: 1,
    size: 1,
    canAdvance: false,
  });
  assert.equal(executed.length, 1);
  for (const invalid of [
    { ...page, index: -1 },
    { ...page, index: 0.2 },
    { ...page, index: 100001 },
    { ...page, limit: 3 },
    { ...page, chartId: "no" },
    { ...page, chartId: "received" },
  ])
    await assert.rejects(r.run(ctx, { page: invalid }), { status: 400 });
  await assert.rejects(r.run(ctx, { page, ...input("workspace", "two") }), {
    status: 400,
  });
  await assert.rejects(r.run({ ...ctx, allowed: false }, { page }), {
    status: 403,
  });
  assert.equal(executed.length, 1);
  db.close();
});

test("split a batch that expands past the base measure cap", async () => {
  const { config, host, db, executed } = sqlite();
  const metrics = Array.from({ length: 22 }, (_, i) => ({
    ...config.metrics[0],
    id: "m" + i,
  }));
  const ratios = Array.from({ length: 11 }, (_, i) => ({
    ...config.metrics[3],
    id: "r" + i,
    numerator: "m" + 2 * i,
    denominator: "m" + (2 * i + 1),
  }));
  const charts = ratios.map(({ id }) => ({
    ...config.charts[0],
    id,
    metric: id,
  }));
  const r = await createDashboard(
    { ...config, charts, metrics: [...metrics, ...ratios] },
    host,
  ).run(ctx);
  assert.equal(executed.length, 2);
  assert.equal(r.charts.length, 11);
  charts.forEach(({ id }, i) => assert.deepEqual(first(r, i), { [id]: 1 }));
  db.close();
});
