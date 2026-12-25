// Deliberately separate from the default suite. Requires a disposable PG17 fixture.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { createClient } from "@flash_board/client";
import { createServer } from "../../apps/server/dist/index.js";
import { prepare } from "../../scripts/embedded-load.mjs";

const db = process.env.TEST_DATABASE_URL;
assert.ok(db, "Provide the disposable fixture_reader TEST_DATABASE_URL");

async function fixture(t, queryRequestsPerMinute) {
  const dir = await mkdtemp(join(tmpdir(), "fb-g11-"));
  const adminToken = randomBytes(32).toString("hex");
  let server;
  t.after(async () => {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await rm(dir, { recursive: true, force: true });
  });
  server = await createServer({
    dataDir: join(dir, "state"),
    adminToken,
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    queryConcurrency: 8,
    queryIdentityConcurrency: 4,
    queryQueueLimit: 32,
    queryIdentityQueueLimit: 16,
    queryQueueTimeoutMs: 10000,
    queryRequestsPerMinute,
    port: 0,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const admin = createClient({ baseUrl, token: adminToken });
  const { tokens, origin, id } = await prepare(
    admin,
    db,
    baseUrl,
    "g11_contention",
  );
  function viewer(token) {
    return createClient({
      baseUrl,
      token,
      fetch: (url, init) =>
        fetch(url, { ...init, headers: { ...init.headers, Origin: origin } }),
    });
  }
  return { admin, id, a: viewer(tokens[0]), b: viewer(tokens[4]) };
}

async function until(read, expected) {
  const start = performance.now();
  let actual;
  do {
    actual = await read();
    if (actual === expected) return;
    await wait(15);
  } while (performance.now() - start < 1500);
  assert.equal(actual, expected, "Deadline exceeded for " + read.name);
}
const total = (result) => Number(result.rows[0].total);

test("G11 saturation releases only the cancelled PostgreSQL statements", async (t) => {
  const { admin, id, a, b } = await fixture(t, 120);
  const monitor = new pg.Client({ connectionString: db });
  await monitor.connect();
  t.after(() => monitor.end());
  const lock = await monitor.query(
    "SELECT current_user AS reader, current_setting('transaction_read_only') AS readonly, pg_try_advisory_lock(47711,2) AS held",
  );
  assert.deepEqual(lock.rows[0], {
    reader: "fixture_reader",
    readonly: "on",
    held: true,
  });
  async function postgresWaiters() {
    const result =
      await monitor.query(`SELECT l.pid FROM pg_locks l JOIN pg_stat_activity a USING (pid)
      WHERE l.locktype='advisory' AND l.classid=47711 AND l.objid=2 AND l.objsubid=2 AND NOT l.granted
      AND a.datname=current_database() AND a.usename=current_user`);
    return result.rowCount;
  }
  const summary = async () => (await admin.listRuns()).summary;
  const before = await summary();
  const started = performance.now();
  const blocked = Array.from({ length: 20 }, () =>
    a.queryChart(id, "total").then(
      () => "unexpected success",
      (e) => e.code,
    ),
  );
  await until(async function queued() {
    return (await summary()).queued;
  }, 16);
  await until(postgresWaiters, 4);
  const { runs } = await a.listRuns(id);
  const running = runs.filter((r) => r.status === "running");
  assert.equal(running.length, 4);
  await assert.rejects(a.queryChart(id, "total"), {
    status: 429,
    code: "QUERY_QUEUE_FULL",
  });
  const results = await Promise.all(
    Array.from({ length: 4 }, () => b.queryChart(id, "total")),
  );
  assert.deepEqual(results.map(total), Array(4).fill(15050000));
  assert.equal(await postgresWaiters(), 4);
  const cancel = (r) => a.cancelRun(r.requestId, id);
  await Promise.all(runs.filter((r) => r.status === "queued").map(cancel));
  assert.equal((await summary()).queued, 0);
  assert.equal(await postgresWaiters(), 4);
  await cancel(running[0]);
  await until(postgresWaiters, 3);
  await Promise.all(running.slice(1).map(cancel));
  assert.deepEqual(
    await Promise.all(blocked),
    Array(20).fill("QUERY_CANCELLED"),
  );
  await until(postgresWaiters, 0);
  const elapsed = Math.ceil(performance.now() - started);
  assert.ok(elapsed < 5000, "Must drain before PostgreSQL statement timeout");
  const end = await summary();
  assert.deepEqual(
    [
      end.active,
      end.queued,
      end.completed - before.completed,
      end.manual - before.manual,
      end.queueFull - before.queueFull,
      end.failed - before.failed,
    ],
    [0, 0, 4, 20, 1, 0],
  );
  await monitor.query("SELECT pg_advisory_unlock(47711,2)");
  assert.equal(total(await a.queryChart(id, "total")), 5050000);
  t.diagnostic(
    `PostgreSQL waiters 4 -> 3 -> 0 in ${elapsed} ms including admission, beta queries and cancellation`,
  );
});

test("G11 real minute window restores the original embed grant", async (t) => {
  const { admin, id, a } = await fixture(t, 2);
  const read = () => a.queryChart(id, "total");
  assert.equal(total(await read()), 5050000);
  const first = performance.now();
  assert.equal(total(await read()), 5050000);
  await assert.rejects(read(), {
    status: 429,
    code: "IDENTITY_QUOTA_EXCEEDED",
  });
  await wait(60100);
  assert.equal(total(await read()), 5050000);
  assert.equal((await admin.listRuns()).summary.rateLimited, 1);
  t.diagnostic(
    `Same embed recovered after ${Math.round(performance.now() - first)} ms`,
  );
});
