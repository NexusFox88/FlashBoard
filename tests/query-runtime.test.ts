import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { QueryRuntime } from "../apps/server/src/query-runtime.js";
import { loadConfig } from "../apps/server/src/config.js";
const config = (extra = {}) =>
  loadConfig({
    adminToken: "runtime-fixture-admin-token-32-chars",
    tokenSecret: "runtime-fixture-secret-32-characters",
    connectionKey: Buffer.alloc(32, 1).toString("base64"),
    queryConcurrency: 2,
    queryIdentityConcurrency: 1,
    queryQueueLimit: 3,
    queryIdentityQueueLimit: 2,
    queryQueueTimeoutMs: 2000,
    ...extra,
  });
const begin = (r: QueryRuntime, owner = "a", quota = owner) =>
  r.begin(randomUUID(), owner, quota, "service", new AbortController());

test("identity queue does not block another identity; cancellation retains active capacity until cleanup", async () => {
  const r = new QueryRuntime(config());
  const a = begin(r),
    waiting = begin(r),
    b = begin(r, "b");
  const freeA = await r.acquire(a);
  let granted = false;
  const next = r.acquire(waiting).then((free) => {
    granted = true;
    return free;
  });
  assert.equal(r.snapshot(waiting).status, "queued");
  const freeB = await r.acquire(b);
  assert.equal(r.snapshot(b).status, "running");
  r.cancel(a);
  assert.equal(r.snapshot(a).status, "cancelling");
  await delay(5);
  assert.equal(
    granted,
    false,
    "cancel signal does not free an executing adapter's slot",
  );
  freeA();
  r.finish(a);
  const freeNext = await next;
  assert.equal(r.snapshot(a).status, "cancelled");
  assert.ok(r.snapshot(waiting).queueMs > 0);
  freeB();
  r.finish(b);
  freeNext();
  r.finish(waiting);
  assert.equal(r.snapshot(waiting).status, "completed");
  assert.throws(() => r.get(a.record.requestId, "b"), { code: "NOT_FOUND" });
  assert.equal(r.list("b").runs.length, 1);
});

test("queue bounds, queue timeout, rate quota and queued cancellation are distinct terminal diagnostics", async () => {
  const r = new QueryRuntime(
    config({
      queryQueueTimeoutMs: 50,
      queryIdentityQueueLimit: 1,
      queryRequestsPerMinute: 3,
    }),
  );
  const active = begin(r),
    queued = begin(r),
    full = begin(r),
    quota = begin(r);
  const free = await r.acquire(active);
  const pending = r.acquire(queued);
  const timed = assert.rejects(pending, { code: "QUERY_QUEUE_TIMEOUT" });
  await assert.rejects(r.acquire(full), { code: "QUERY_QUEUE_FULL" });
  r.finish(full, "QUERY_QUEUE_FULL");
  await assert.rejects(r.acquire(quota), { code: "IDENTITY_QUOTA_EXCEEDED" });
  r.finish(quota, "IDENTITY_QUOTA_EXCEEDED");
  await timed;
  r.finish(queued, "QUERY_QUEUE_TIMEOUT");
  assert.equal(r.snapshot(queued).status, "rejected");
  assert.equal(r.snapshot(full).executionMs, 0);
  const other = begin(r, "b");
  const freeOther = await r.acquire(other);
  const cancel = begin(r, "b");
  const cancelled = assert.rejects(r.acquire(cancel), {
    code: "QUERY_CANCELLED",
  });
  r.cancel(cancel);
  await cancelled;
  r.finish(cancel);
  assert.equal(r.snapshot(cancel).status, "cancelled");
  free();
  r.finish(active);
  freeOther();
  r.finish(other);
});

test("diagnostic retention is bounded and excludes owner, quota, SQL, parameters and results", () => {
  const r = new QueryRuntime(config());
  const first = begin(r, "secret-owner", "secret-quota");
  r.finish(first);
  for (let i = 0; i < 1100; i++) r.finish(begin(r));
  assert.throws(() => r.get(first.record.requestId), { code: "NOT_FOUND" });
  assert.equal(r.list().runs.length, 100);
  assert.equal(r.list().retentionLimit, 1000);
  r.finish(first, "DATABASE_ERROR");
  assert.equal(r.list().summary?.completed, 1101);
  assert.equal(r.list().summary?.failed, 0);
  assert.equal(r.list("a").summary, undefined);
  assert.doesNotMatch(
    JSON.stringify(r.list()),
    /secret|controller|quota|owner|sql|parameters|rows/,
  );
});

test("quota windows reset without resetting an active identity's concurrency", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const r = new QueryRuntime(config({ queryRequestsPerMinute: 1 }));
  const active = begin(r);
  const free = await r.acquire(active);
  await assert.rejects(r.acquire(begin(r)), {
    code: "IDENTITY_QUOTA_EXCEEDED",
  });
  now += 60001;
  const queued = begin(r);
  const next = r.acquire(queued);
  assert.equal(r.snapshot(queued).status, "queued");
  free();
  r.finish(active);
  (await next)();
  r.finish(queued);
  assert.equal(r.snapshot(queued).status, "completed");
});
