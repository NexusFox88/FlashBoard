import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import pg from "pg";
import {
  ledger,
  langfuseDay,
  liteLLMDay,
  stripePaidCents,
  supabaseIdentity,
  clerkIdentity,
  report,
} from "../examples/customer-usage/adapters.mjs";
import { sample } from "../examples/customer-usage/sample.mjs";

const day = "2026-06-11";
test("two independent customer reports keep each source and workspace separate", async () => {
  const [a, b] = await Promise.all([sample(0), sample(1)]);
  assert.deepEqual(
    [a.estimateMicros, a.projectUSD, a.gateway, a.paidCents],
    [11500000, 11.25, { attempts: 3, amount: 11.75 }, 4900],
  );
  assert.deepEqual(
    [b.estimateMicros, b.projectUSD, b.gateway, b.paidCents],
    [5000000, 4.75, { attempts: 1, amount: 5 }, 1900],
  );
  assert.deepEqual(
    a.rows.map((r) => r.model),
    ["Atlas", "Swift"],
  );
  assert.deepEqual(
    b.rows.map((r) => r.model),
    ["Atlas"],
  );
  assert.doesNotMatch(
    JSON.stringify(a),
    /tenant|sessionId|userId|customer|step_1|Authorization/,
  );
  await assert.rejects(sample(2), /Unknown sample/);
});

test("AI SDK retries, historical rates, zero counts and missing usage", (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  const store = ledger(db);
  const entry = { id: "step1", day, model: "Atlas" };
  const rate = { input: 1, output: 2 };
  const event = { inputTokens: 5, outputTokens: 3 };
  assert.equal(store.record("a", entry, event, rate), "created");
  assert.equal(store.record("a", entry, event, rate), "duplicate");
  assert.equal(
    store.record("b", entry, { inputTokens: 0, outputTokens: 0 }, rate),
    "created",
  );
  assert.throws(
    () => store.record("a", entry, event, { input: 1, output: 3 }),
    /Conflicting/,
  );
  assert.throws(() =>
    store.record("a", entry, { inputTokens: -1, outputTokens: 0 }, rate),
  );
  assert.throws(() => store.record("a", entry, { inputTokens: 0 }, rate));
  assert.throws(() =>
    store.record("a", entry, event, {
      input: Number.MAX_SAFE_INTEGER,
      output: 0,
    }),
  );
  assert.throws(() =>
    store.record("a", { ...entry, day: "2026-02-29" }, event, rate),
  );
  assert.equal(store.summarize("a", day).estimateMicros, 11);
  assert.equal(store.summarize("b", day).estimateMicros, 0);
  assert.equal(store.summarize("a", "2026-06-10").estimateMicros, null);
});

test("a removed membership, a tenant switch and a different viewer discard in-flight results", async (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  const store = ledger(db),
    identity = { tenant: "a", userId: "1" };
  for (const after of [
    null,
    { tenant: "b", userId: "1" },
    { tenant: "a", userId: "2" },
  ]) {
    let viewer = identity;
    const bindings = new Map([
      [
        "a",
        {
          project: () => {
            viewer = after;
            return 1;
          },
          gateway: () => ({ attempts: 1, amount: 0 }),
          invoice: () => 25,
        },
      ],
    ]);
    await assert.rejects(
      report(
        async () => {
          if (!viewer) throw Error("Access denied");
          return viewer;
        },
        store,
        bindings,
        day,
      ),
      /Access/,
    );
  }
  await assert.rejects(
    report(async () => identity, store, new Map(), day),
    /Access denied/,
  );
});

test("reject a stale Clerk session, an unrelated member and a denied Supabase membership", async () => {
  const auth = async () => ({ sessionId: "s", userId: "u", orgId: "a" });
  for (const [status, org, member] of [
    ["ended", "a", "u"],
    ["active", "b", "u"],
    ["active", "a", "other"],
  ]) {
    const admin = {
      sessions: {
        getSession: async () => ({
          id: "s",
          userId: "u",
          status,
          lastActiveOrganizationId: org,
        }),
      },
      organizations: {
        getOrganizationMembershipList: async () => ({
          data: [
            { organization: { id: "a" }, publicUserData: { userId: member } },
          ],
        }),
      },
    };
    await assert.rejects(clerkIdentity(auth, admin), /Access denied/);
  }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data: { tenant: "b" } }),
    }),
  };
  await assert.rejects(
    supabaseIdentity(client, "viewer", "a"),
    /Access denied/,
  );
});

test("Langfuse excludes the midnight boundary and keeps unknown cost distinct from zero", async () => {
  const spec = {
    origin: "https://project.invalid",
    publicKey: "project",
    secret: "synthetic",
  };
  const row = {
    time_dimension: day + "T00:00:00Z",
    sum_totalCost: 0,
    count_count: 1,
  };
  const read = (data) =>
    langfuseDay(spec, day, async (url, options) => {
      assert.equal(url.pathname, "/api/public/v2/metrics");
      assert.equal(
        JSON.parse(url.searchParams.get("query")).toTimestamp,
        "2026-06-12T00:00:00.000Z",
      );
      assert.equal(options.redirect, "error");
      return Response.json({ data });
    });
  assert.equal(
    await read([
      row,
      { ...row, time_dimension: "2026-06-12T00:00:00Z", sum_totalCost: 3 },
    ]),
    0,
  );
  assert.equal(await read([{ ...row, sum_totalCost: null }]), null);
  assert.equal(await read([]), null);
  await assert.rejects(read([row, row]), /Ambiguous/);
  await assert.rejects(read([{ ...row, sum_totalCost: -1 }]), /negative/);
  await assert.rejects(
    langfuseDay({ ...spec, origin: "http://project.invalid" }, day),
    /configuration/,
  );
});

test("Stripe compares one paid USD invoice in the expected mode and currency", async () => {
  const item = {
    id: "in_1",
    customer: "cus_1",
    currency: "usd",
    livemode: false,
    status: "paid",
    amount_paid: 0,
  };
  const read = (change) =>
    stripePaidCents(
      { invoices: { retrieve: async () => ({ ...item, ...change }) } },
      { customer: "cus_1", invoice: "in_1", live: false },
    );
  assert.equal(await read({}), 0);
  for (const change of [
    { amount_paid: -1 },
    { amount_paid: 1.2 },
    { currency: "jpy" },
    { id: "other" },
    { customer: "other" },
    { status: "open" },
    { livemode: true },
  ])
    await assert.rejects(read(change));
});

test("LiteLLM keeps incomplete cost unknown and binds the trusted team", async () => {
  const gateway = {
    async query(sql, args) {
      assert.match(sql, /team_id=\$1/);
      assert.deepEqual(args, [
        "team_a",
        "2026-06-11T00:00:00.000Z",
        "2026-06-12T00:00:00.000Z",
      ]);
      return { rows: [{ attempts: "2", amount: 0.5, complete: false }] };
    },
  };
  assert.deepEqual(await liteLLMDay(gateway, "team_a", day), {
    attempts: 2,
    amount: null,
  });
  for (const row of [
    { attempts: null },
    { attempts: "1", complete: true, amount: -1 },
    { attempts: "1", complete: true, amount: null },
  ]) {
    await assert.rejects(
      liteLLMDay({ query: async () => ({ rows: [row] }) }, "team_a", day),
    );
  }
});

test(
  "LiteLLM PostgreSQL excludes another team and the following UTC day",
  { skip: !process.env.CUSTOMER_USAGE_TEST_PG },
  async (t) => {
    const url = new URL(process.env.CUSTOMER_USAGE_TEST_PG);
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.pathname, "/customer_usage_test");
    const db = new pg.Client({ connectionString: url.href });
    await db.connect();
    t.after(() => db.end());
    await db.query(
      `CREATE TEMP TABLE "LiteLLM_SpendLogs"(team_id text, "startTime" timestamp, spend double precision)`,
    );
    await db.query(`INSERT INTO "LiteLLM_SpendLogs" VALUES
    ('a','2026-06-11',0.25),('a','2026-06-11 23:59:59.999',0.375),
    ('a','2026-06-12',120), ('b','2026-06-11',99)`);
    assert.deepEqual(await liteLLMDay(db, "a", day), {
      attempts: 2,
      amount: 0.625,
    });
    assert.deepEqual(await liteLLMDay(db, "c", day), {
      attempts: 0,
      amount: null,
    });
  },
);
