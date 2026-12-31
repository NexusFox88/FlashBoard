import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  createDashboard,
  createQueryDashboard,
  ReportError,
} from "@flash_board/sdk";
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

const order = {
  team: "a",
  id: "1",
  day: "2026-12-01",
  region: "West",
  amount: 1000,
  cost: 500,
  note: "private",
};
const orders = [
  order,
  { ...order },
  { ...order, id: "2", amount: 9000, cost: 8100 },
  { ...order, id: "3", region: "East", amount: 2000, cost: null },
  { ...order, id: "4", day: "2027-01-01", amount: 120, cost: 0 },
];
const sum = (rows) => rows.reduce((n, r) => n + r.amount, 0);
const business = {
  scope: ["team"],
  key: ["id"],
  dimensions: [
    { field: "day", type: "date", filterable: true },
    { field: "region", type: "string", filterable: true },
  ],
  metrics: {
    sales: sum,
    margin(rows) {
      const priced = rows.filter((r) => r.cost !== null);
      return sum(priced)
        ? priced.reduce((n, r) => n + r.amount - r.cost, 0) / sum(priced)
        : null;
    },
  },
  charts: [
    {
      id: "sales",
      title: "Sales",
      metric: "sales",
      type: "metric",
      details: ["id", "cost"],
    },
    { id: "ratio", title: "Margin", metric: "margin", type: "metric" },
    {
      id: "byRegion",
      title: "Sales by region",
      type: "bar",
      dimension: "region",
      metric: "sales",
      limit: 1,
    },
  ],
};
const beforeJan = { field: "day", op: "lt", value: "2027-01-01" };
test("one scoped read, repeat delivery, independent metric denominators, category paging and safe records", async () => {
  let reads = 0,
    grants = 0,
    allowed = true;
  const d = createQueryDashboard(business, {
    authorize: (id) => {
      grants++;
      return allowed ? { team: id } : null;
    },
    load: async ({ scope, signal, limit, filters }) => {
      assert.equal(scope.team, "a");
      assert.equal(limit, 5001);
      signal.throwIfAborted();
      reads++;
      filters.length = 0;
      return orders;
    },
  });
  const result = await d.run("a", { filters: [beforeJan] });
  assert.equal(reads, 1);
  assert.equal(first(result, 0).sales, 12000);
  assert.equal(first(result, 1).margin, 0.14);
  assert.deepEqual(first(result, 2), { region: "East", sales: 2000 });
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(
    first(
      await d.run("a", {
        page: { chartId: "byRegion", index: 1 },
        filters: [beforeJan],
      }),
      0,
    ).sales,
    10000,
  );
  const east = input("region", "East").filters;
  const single = await d.run("a", { chartId: "ratio", filters: east });
  assert.equal(single.charts.length, 1);
  assert.equal(first(single, 0).margin, null);
  assert.equal(
    first(
      await d.run("a", {
        chartId: "ratio",
        filters: input("day", "2027-01-01").filters,
      }),
      0,
    ).margin,
    1,
  );
  const detail = { drill: { chartId: "sales" }, filters: east };
  assert.deepEqual((await d.run("a", detail)).charts[0].data.rows, [
    { id: "3", cost: null },
  ]);
  assert.equal(reads, 5);
  allowed = false;
  await assert.rejects(d.run("a", detail), { status: 403 });
  assert.equal(grants, 6);
  assert.equal(reads, 5);
});
test("query bindings reject unsupported controls before any read", async () => {
  let reads = 0;
  const d = createQueryDashboard(business, {
    authorize: () => ({ team: "a" }),
    load: async () => {
      reads++;
      return [];
    },
  });
  for (const q of [
    input("team", "b"),
    input("day", "2026-02-29"),
    input("region", 5),
    input("region", "a", "lt"),
    { fields: ["note"] },
    { chartId: "bad" },
    { page: { chartId: "sales", index: 1 } },
    { chartId: "sales", drill: { chartId: "sales" } },
    { drill: { chartId: "ratio" } },
    { drill: { chartId: "sales", index: 100 } },
  ])
    await assert.rejects(d.run({}, q), { status: 400 });
  assert.equal(reads, 0);
  assert.throws(() =>
    createQueryDashboard(
      { ...business, charts: [{ ...business.charts[0], details: ["team"] }] },
      {},
    ),
  );
});
test("reject overflows, mixed owners, inconsistent replays, unsafe output and incomplete identity", async () => {
  for (const [data, status] of [
    [[order, { ...order, cost: 2 }], 409],
    [[{ ...order, team: "other" }], 403],
    [[{ ...order, team: undefined }], 403],
    [[{ ...order, id: "" }], 500],
    [Array(5001).fill(order), 422],
  ]) {
    const d = createQueryDashboard(business, {
      authorize: () => ({ team: "a" }),
      load: async () => data,
    });
    await assert.rejects(d.run("a"), { status });
  }
  const d = createQueryDashboard(business, {
    authorize: () => ({ team: "a" }),
    load: async () => {
      throw Error("confidential");
    },
  });
  const res = await d.handle(
    new Request("https://example.com", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
    {},
  );
  assert.deepEqual(await res.json(), { error: "QUERY_FAILED" });
});
test("record pages sort by identity, enforce the projection, and repeat access checks", async () => {
  const d = createQueryDashboard(business, {
    authorize: (team) => ({ team }),
    load: async () =>
      Array.from({ length: 51 }, (_, id) => ({ ...order, id: 50 - id })),
  });
  const page = await d.run("a", { drill: { chartId: "sales", index: 1 } });
  assert.deepEqual(page.charts[0].data.rows, [{ id: 50, cost: 500 }]);
  assert.equal(page.charts[0].page.canAdvance, false);
  await assert.rejects(d.run("b", { drill: { chartId: "sales", index: 1 } }), {
    status: 403,
  });
});
test("single SQL panel plans no hidden metrics", async () => {
  const { report, db, executed } = sqlite();
  const { charts } = await report.run(ctx, { chartId: "received" });
  assert.equal(charts.length, 1);
  assert.equal(charts[0].id, "received");
  assert.equal(executed.length, 1);
  assert.doesNotMatch(executed[0].text, /automated/);
  await assert.rejects(report.run(ctx, { drill: { chartId: "received" } }), {
    status: 400,
  });
  db.close();
});

test("host exceptions cannot choose the HTTP response or expose internal details", async () => {
  const report = createQueryDashboard(business, {
    authorize: () => ({ team: "a" }),
    load() {
      throw new ReportError(409, "unexpected customer data");
    },
  });
  const res = await report.handle(
    new Request("https://example.org/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
    {},
  );
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "QUERY_FAILED" });
});

test("explained SQL ratios share one statement and keep operands private by default", async () => {
  const { config, host, db, executed } = sqlite();
  try {
    const ratio = config.charts.find((c) => c.id === "share");
    const plain = await createDashboard(config, host).run(ctx);
    assert.ok(!plain.charts[2].explanation);
    executed.length = 0;
    const report = createDashboard(
      {
        ...config,
        charts: [
          config.charts[0],
          { ...ratio, explain: { formula: "Automated ÷ reviewed" } },
        ],
      },
      host,
    );
    const result = await report.run(ctx);
    assert.equal(executed.length, 1);
    const x = result.charts[1].explanation;
    assert.equal(x.numerator, 3);
    assert.equal(x.denominator, 10);
    assert.deepEqual(result.charts[1].data.columns, ["rate"]);
    assert.doesNotMatch(
      JSON.stringify(x),
      /workspace|support_daily|reviewed_id|SELECT/,
    );
    const single = await report.run(ctx, {
      chartId: "share",
      ...input("channel", "Widget"),
    });
    assert.equal(first(single, 0).rate, null);
    assert.equal(single.charts[0].explanation.denominator, 0);
    assert.deepEqual(
      single.charts[0].explanation.filters,
      input("channel", "Widget").filters,
    );
  } finally {
    db.close();
  }
});
test("business explanation matches eligible drill records, null, zero, filters and replay", async () => {
  const row = { team: "one", id: 1, region: "West", a: 10, c: 0 };
  const rows = [
    row,
    row,
    { ...row, id: 2, c: null },
    { ...row, id: 3, region: "East", c: null },
  ];
  const total = (rs) => rs.reduce((sum, r) => sum + r.a, 0);
  const model = {
    scope: ["team"],
    key: ["id"],
    dimensions: [{ field: "region", type: "string", filterable: true }],
    eligible: { rate: (r) => r.c !== null },
    metrics: { total, profit: total, rate: (rs) => (rs.length ? 1 : null) },
    charts: [
      {
        id: "m",
        metric: "rate",
        title: "Margin",
        type: "metric",
        details: ["id"],
        explain: {
          formula: "Profit ÷ sales",
          numerator: "profit",
          denominator: "total",
        },
      },
    ],
  };
  const host = {
    authorize: (ok) => (ok ? { team: "one" } : null),
    load: () => rows,
  };
  const report = createQueryDashboard(model, host);
  const west = input("region", "West");
  const { explanation: x } = (await report.run(true, west)).charts[0];
  assert.deepEqual(
    [x.included, x.excluded, x.duplicates, x.numerator, x.denominator],
    [1, 1, 1, 10, 10],
  );
  assert.doesNotMatch(JSON.stringify(x), /team|one|profit|total/);
  assert.deepEqual(
    (await report.run(true, { ...west, drill: { chartId: "m" } })).charts[0]
      .data.rows,
    [{ id: 1 }],
  );
  const east = await report.run(true, input("region", "East"));
  assert.equal(first(east, 0).rate, null);
  assert.equal(east.charts[0].explanation.duplicates, 0);
  await assert.rejects(report.run(false, west), { status: 403 });
  await assert.rejects(
    createQueryDashboard(
      { ...model, metrics: { ...model.metrics, rate: () => 2 } },
      host,
    ).run(true),
    { code: "METRIC_MISMATCH" },
  );
  assert.throws(() =>
    createQueryDashboard(
      {
        ...model,
        charts: [
          { ...model.charts[0], explain: { formula: "a", numerator: "total" } },
        ],
      },
      host,
    ),
  );
});

test("recheck the same grant after reading, including revocation and a different viewer in the same team", async () => {
  for (const next of [
    null,
    { team: "b", viewerId: 1 },
    { team: "a", viewerId: 2 },
    { team: "a", viewerId: "1" },
  ]) {
    let grant = { team: "a", viewerId: 1 };
    const report = createQueryDashboard(business, {
      recheckAccess: true,
      authorize: () => grant,
      async load({ scope }) {
        assert.deepEqual(Object.keys(scope), ["team"]);
        grant = next;
        return [order];
      },
    });
    await assert.rejects(report.run(null), { status: 403 });
  }
});
test("an expired authorization cannot start a read and a stalled recheck cannot return data", async () => {
  for (const on of [1, 2]) {
    let checks = 0,
      reads = 0;
    const report = createQueryDashboard(
      { ...business, timeoutMs: 25 },
      {
        recheckAccess: true,
        authorize: async () =>
          ++checks === on
            ? new Promise((r) => setTimeout(() => r({ team: "a" }), 100))
            : { team: "a" },
        load: () => {
          reads++;
          return [order];
        },
      },
    );
    await assert.rejects(report.run(null), { status: 504 });
    assert.equal(reads, on - 1);
  }
});
