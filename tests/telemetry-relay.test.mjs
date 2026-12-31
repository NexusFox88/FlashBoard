import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import relay, { HourlyMetrics } from "../integrations/telemetry/worker.mjs";
import { probe } from "../packages/cli/src/usage.ts";

const event = {
  id: probe,
  operation: "add_auto",
  result: "ok",
  surface: "sdk",
  version: "0.6.0",
  os: "darwin",
  arch: "arm64",
};
const uuid = crypto.randomUUID();
function fixture(t) {
  const db = new Database(":memory:");
  t.after(() => db.close());
  const counters = new HourlyMetrics({
    storage: {
      sql: {
        exec(sql, ...args) {
          const stmt = db.prepare(sql);
          return stmt.reader ? stmt.all(...args) : stmt.run(...args);
        },
      },
    },
  });
  const allow = { limit: async () => ({ success: true }) };
  const env = {
    POSTHOG_PROJECT_TOKEN: "synthetic",
    PER_INSTALL: allow,
    TOTAL: allow,
    METRICS: {
      idFromName: (x) => x,
      get: () => ({
        fetch: (url, init) => counters.fetch(new Request(url, init)),
      }),
    },
  };
  const sent = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    sent.push({ url, ...options });
    return new Response("", { status });
  });
  async function send(
    value = event,
    headers = {},
    path = "/v1",
    method = "POST",
  ) {
    const body = typeof value === "string" ? value : JSON.stringify(value);
    const req = new Request("https://relay.invalid" + path, {
      method,
      headers: {
        "content-length": String(Buffer.byteLength(body)),
        "content-type": "application/json",
        "x-flashboard-event": uuid,
        authorization: "Bearer secret-credential",
        "x-forwarded-for": "192.0.2.1",
        cookie: "private-cookie",
        ...headers,
      },
      body: method === "GET" ? null : body,
    });
    const tasks = [];
    const response = await relay.fetch(req, env, {
      waitUntil: (task) => tasks.push(task),
    });
    await Promise.all(tasks);
    return response.status;
  }
  return {
    send,
    sent,
    env,
    db,
    upstream: (n) => {
      status = n;
    },
    report: async () =>
      (await counters.fetch(new Request("https://metrics.local"))).json(),
  };
}

test("closed wire schema rejects private fields, unknown choices, oversized and malformed requests", async (t) => {
  const { send, sent, report } = fixture(t);
  for (const e of [
    null,
    "{",
    [],
    { ...event, id: "0".repeat(32) },
    { ...event, extra: "private" },
    { ...event, operation: "connect" },
    { ...event, result: "private-error" },
    { ...event, surface: "constructor" },
    { ...event, id: "email@example.test" },
    { ...event, version: "1.0.0+private" },
    { ...event, arch: "intel" },
    { ...event, os: "host" },
  ])
    assert.equal(await send(e), 400);
  assert.equal(await send(event, { "x-flashboard-event": "" }), 400);
  assert.equal(await send(event, { "content-encoding": "gzip" }), 415);
  assert.equal(await send(event, { "content-type": "text/plain" }), 415);
  assert.equal(await send(event, { "content-length": "8" }), 413);
  assert.equal(await send(" ".repeat(513)), 413);
  assert.equal(await send(event, {}, "/v1?value=x"), 404);
  assert.equal(await send(event, {}, "/health", "GET"), 404);
  assert.equal(await send(event, {}, "/v1", "GET"), 405);
  assert.equal(await send(event, { dnt: "1" }), 403);
  assert.equal(await send(event, { "sec-gpc": "1" }), 403);
  assert.equal(sent.length, 0);
  const { totals } = await report();
  assert.equal(totals.unclassified.rejected, 17);
  assert.equal(totals.probe.received, 0);
});
test("the relay reconstructs a single event without inbound request data and separates probes", async (t) => {
  const { send, report, sent, db } = fixture(t);
  assert.equal(await send(), 202);
  const other = {
    ...event,
    id: "f".repeat(32),
    operation: "query",
    surface: "mcp",
  };
  assert.equal(await send(other), 202);
  assert.equal(sent[0].url, "https://us.i.posthog.com/i/v0/e/");
  assert.equal(sent[0].redirect, "manual");
  assert.deepEqual(sent[0].headers, { "Content-Type": "application/json" });
  const { id, ...properties } = event;
  assert.deepEqual(JSON.parse(sent[0].body), {
    event: "flashboard_usage_v1",
    api_key: "synthetic",
    uuid,
    properties: {
      ...properties,
      distinct_id: "flashboard-" + probe,
      $ip: "0.0.0.0",
      $process_person_profile: false,
      $geoip_disable: true,
    },
  });
  db.prepare("INSERT INTO hourly VALUES(0,'usage','forwarded',99)").run();
  const r = await report();
  assert.equal(r.totals.usage.forwarded, 1);
  assert.equal(r.totals.probe.forwarded, 1);
  assert(!JSON.stringify(r).includes(other.id));
  assert(!JSON.stringify(r).includes(probe));
  assert(!JSON.stringify(r).includes(event.operation));
});
test("limits, missing secrets, upstream failures and counter outages are distinguishable", async (t) => {
  const { env, send, sent, report, upstream } = fixture(t);
  const limit = env.TOTAL;
  for (const key of ["TOTAL", "PER_INSTALL"]) {
    env[key] = { limit: async () => ({ success: false }) };
    assert.equal(await send(), 429);
    env[key] = limit;
  }
  env.POSTHOG_PROJECT_TOKEN = "";
  assert.equal(await send(), 503);
  assert.equal(sent.length, 0);
  env.POSTHOG_PROJECT_TOKEN = "synthetic";
  upstream(307);
  assert.equal(await send(), 502);
  upstream(500);
  assert.equal(await send(), 502);
  upstream(429);
  assert.equal(await send(), 429);
  const {
    totals: { probe: p },
  } = await report();
  assert.deepEqual(
    [p.received, p.limited, p.unavailable, p.accepted, p.upstream_failed],
    [6, 2, 1, 3, 3],
  );
  upstream(200);
  delete env.METRICS;
  assert.equal(await send(), 202);
});
