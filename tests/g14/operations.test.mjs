import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import Database from "better-sqlite3";
import { join } from "node:path";
import { fixture } from "../../examples/metric-review/fixture.mjs";
import { SQLiteExecutor } from "../../apps/server/dist/data/sqlite.js";
import { databaseSignal } from "../../apps/server/dist/data/execution-context.js";
import { openOperations } from "../../apps/server/dist/operations.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
async function operator(f) {
  const { token } = await f.admin.createServiceCredential({
    name: "Collector",
    scopes: ["operations:read"],
    connectionIds: "*",
    expiresIn: 600,
  });
  return async (params = {}, status = 200, credential = token) => {
    const response = await fetch(
      f.baseUrl + "/api/operations?" + new URLSearchParams(params),
      { headers: { Authorization: "Bearer " + credential } },
    );
    assert.equal(response.status, status);
    return response.json();
  };
}
test(
  "G14 • 80 independently identified operations and signing key cutovers",
  { timeout: 90000 },
  async (t) => {
    let pause;
    class Controlled extends SQLiteExecutor {
      async execute(...args) {
        if (pause) {
          const signal = databaseSignal();
          pause();
          await new Promise((resolve) =>
            signal.addEventListener("abort", resolve, { once: true }),
          );
          signal.throwIfAborted();
        }
        return super.execute(...args);
      }
    }
    let last;
    const original = globalThis.fetch;
    globalThis.fetch = async (...args) => {
      const response = await original(...args);
      last = response.headers.get("x-request-id");
      return response;
    };
    t.after(() => {
      globalThis.fetch = original;
    });
    const f = await fixture({
      operationsRetention: 1000,
      executor: new Controlled(),
    });
    t.after(f.dispose);
    const page = await operator(f);
    const id = f.board.id;
    const make = (tenant = "alpha") =>
      f.admin.createEmbed(id, {
        ...f.scope(tenant, f.policy.finance),
        accessKey: "identity-sentinel-0921",
      });
    const read = (token) => f.viewer(token).queryChart(id, "total");
    const secrets = [
      "SELECT sql_sentinel_442",
      "filter-sentinel-462",
      "identity-sentinel-0921",
      f.author.token,
    ];
    const log = [];
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write;
      stream.write = function (chunk, ...args) {
        log.push(String(chunk));
        return write.call(this, chunk, ...args);
      };
      t.after(() => {
        stream.write = write;
      });
    }
    const entries = [];
    const expected = new Map();
    const mark = (key, rid = last) => {
      assert.ok(rid && !expected.has(rid));
      expected.set(rid, key);
    };
    const initial = await page();
    let cursor = initial.high;
    for (let i = 0; i < 10; i++) {
      const grant = await make();
      secrets.push(grant.token);
      assert.equal((await read(grant.token)).rows[0].revenue, 1200);
      mark("query.completed");
      await assert.rejects(
        f
          .viewer(grant.token)
          .queryChart(id, "total", [
            { field: "tenant", op: "eq", value: secrets[1] },
          ]),
      );
      mark("query.rejected");
      const ready = Promise.withResolvers();
      pause = ready.resolve;
      const cancelled = assert.rejects(read(grant.token), {
        code: "QUERY_CANCELLED",
      });
      await ready.promise;
      const running = (await f.admin.listRuns()).runs.find(
        (r) => r.status === "running",
      );
      await f.admin.cancelRun(running.requestId);
      await cancelled;
      pause = null;
      mark("query.cancelled", running.requestId);
      const removed = await make();
      await f.admin.revokeEmbedSessions(id, { sessionId: removed.sessionId });
      mark("revoke.completed");
      await f.restart(true, i === 0 ? 3 : 0);
      const rotated = await page({
        stream: initial.stream,
        after: cursor,
        limit: 500,
      });
      const changes = rotated.events.filter((e) => e.action === "rotate");
      assert.equal(changes.length, 1);
      mark("rotate.completed", changes[0].operationId);
      cursor = rotated.high;
      if (i < 2) {
        if (!i) assert.equal((await read(grant.token)).rows[0].revenue, 1200);
        const fresh = await make();
        assert.equal((await read(fresh.token)).rows[0].revenue, 1200);
        await assert.rejects(read(removed.token));
        const bad = await fetch(f.baseUrl + "/api/dashboards/" + id, {
          headers: {
            Authorization: "Bearer " + fresh.token,
            Origin: "https://wrong.invalid",
          },
        });
        assert.equal(bad.status, 403);
        await assert.rejects(
          f
            .viewer(fresh.token)
            .queryChart(id, "total", [
              { field: "tenant", op: "eq", value: "beta" },
            ]),
        );
        if (!i) await wait(3100);
        await assert.rejects(read(grant.token));
      }
      const d = await f.create("net");
      const options = { expectedVersion: d.version };
      const { binding } = await f.verifier.api.checkDraft(d.id, options);
      await f.verifier.api.reviewDraft(d.id, {
        ...options,
        binding,
        passed: true,
        expiresAt: new Date(Date.now() + 120000).toISOString(),
      });
      mark("review.completed");
      const release = await f.publisher.api.publishDraft(d.id, options);
      mark("publish.completed");
      await f.publisher.api.rollbackRelease(release.id, {
        expectedVersion: release.version,
      });
      mark("rollback.completed");
    }
    await fetch(f.baseUrl + "/api/query", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + f.author.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql: secrets[0] }),
    });
    const all = await page({ limit: 500 });
    assert.equal(all.next, all.high);
    assert.equal(new Set(all.events.map((e) => e.operationId)).size, all.high);
    for (const e of all.events) {
      if (!expected.has(e.operationId)) continue;
      assert.equal(e.action + "." + e.result, expected.get(e.operationId));
      assert.ok(
        Date.parse(e.at) && e.version && /^[a-f0-9]{64}$/.test(e.subject),
      );
      entries.push(e.operationId);
    }
    assert.equal(entries.length, 80);
    for (const s of secrets) {
      assert.ok(!JSON.stringify(all).includes(s));
      assert.ok(!log.join("").includes(s));
    }
    console.log(
      "G14 operations",
      JSON.stringify({
        counts: Object.fromEntries(
          [...new Set(expected.values())].map((k) => [
            k,
            [...expected.values()].filter((v) => v === k).length,
          ]),
        ),
        ids: entries,
        total: all.high,
        sentinelHits: { logs: 0, export: 0 },
        negativeChecks: 6,
      }),
    );
  },
);
test("G14 • interrupted collector, durable cursor, duplicate read, restricted access, missing record", async (t) => {
  const f = await fixture({ operationsRetention: 500 });
  t.after(f.dispose);
  const page = await operator(f);
  const grant = await f.admin.createEmbed(
    f.board.id,
    f.scope("alpha", f.policy.finance),
  );
  const viewer = f.viewer(grant.token);
  for (const token of [grant.token, f.author.token]) await page({}, 403, token);
  const { stream, high: base } = await page();
  const query = () => viewer.queryChart(f.board.id, "total");
  for (let i = 0; i < 40; i++) await query();
  const first = await page({ after: base, stream, limit: 25 });
  for (let i = 0; i < 35; i++) await query();
  await f.restart();
  for (let i = 0; i < 25; i++) await query();
  const replay = await page({ after: base, stream, limit: 25 });
  assert.deepEqual(first.events, replay.events);
  assert.equal(first.next, replay.next);
  assert.equal(replay.high, base + 100);
  const rest = await page({ after: first.next, stream });
  const events = [...first.events, ...replay.events, ...rest.events];
  assert.equal(events.length, 125);
  assert.equal(new Set(events.map((e) => e.operationId)).size, 100);
  assert.equal(rest.next, base + 100);
  const db = new Database(join(f.dir, "metadata", "operations.sqlite"));
  db.prepare("DELETE FROM events WHERE seq=?").run(base + 72);
  db.close();
  assert.equal(
    (await page({ after: first.next, stream }, 409)).error.code,
    "OPERATIONS_GAP",
  );
  console.log(
    "G14 collector",
    JSON.stringify({
      read: events.length,
      distinct: 100,
      replayed: 25,
      gapDetected: true,
      roles: [403, 403, 200],
    }),
  );
});
test("G14 • trim and reset never move a collector forward silently", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fb-operations-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const log = openOperations(dir, 2, "key");
  try {
    for (const id of ["a", "b", "c"])
      log.record(id, "viewer", { action: "query" }, "completed");
    assert.throws(() => log.page({ after: 0, limit: 100 }), {
      code: "OPERATIONS_GAP",
    });
    assert.throws(() => log.page({ stream: "other", after: 1, limit: 100 }), {
      code: "OPERATIONS_GAP",
    });
    assert.equal(log.page({ after: 1, limit: 100 }).events.length, 2);
  } finally {
    log.close();
  }
});
