import test from "node:test";
import assert from "node:assert/strict";
import { score, classify } from "../scripts/embedded-load.mjs";

test("G11: nearest-rank thresholds, non-success budget and isolation are independent", () => {
  const values = Array.from({ length: 4800 }, (_, slot) => ({
    slot,
    status: "ok",
    ms: slot < 4560 ? 1000 : slot < 4752 ? 2000 : 2500,
  }));
  const result = () => score(values, 600);
  assert.equal(result().p95, 1000);
  assert.equal(result().p99, 2000);
  assert.equal(result().withinBudget, true);
  for (const i of [4559, 4751]) {
    values[i].ms++;
    assert.equal(result().withinBudget, false);
    values[i].ms--;
  }
  for (const status of ["wrong", "isolation", "invalid"]) {
    values[0].status = status;
    assert.equal(result().withinBudget, false);
  }
  values[0].status = "ok";
  for (let i = 1; i <= 5; i++) {
    values[4800 - i] = {
      slot: 4800 - i,
      status: i % 2 ? "missed" : "timeout",
      ms: 10000,
    };
    assert.equal(result().withinBudget, i <= 4);
  }
  assert.throws(() => score(values.slice(1), 600));
  values[0].slot = 1;
  assert.throws(result);
});

test("G11: reject a swapped tenant total, mixed data and unexpected result shapes", () => {
  const result = (total) => ({
    columns: ["total"],
    rows: [{ total }],
    rowCount: 1,
    truncated: false,
  });
  assert.equal(classify(result("5050000"), 3), "ok");
  assert.equal(classify(result(15050000), 7), "ok");
  assert.equal(classify(result(5050000), 4), "isolation");
  assert.equal(classify(result(20100000), 0), "isolation");
  assert.equal(classify(result(5050001), 0), "wrong");
  assert.equal(classify(result([5050000]), 0), "invalid");
  assert.equal(classify({ ...result(5050000), truncated: true }, 0), "invalid");
  assert.equal(
    classify({ ...result(5050000), rows: [{ total: 5050000, other: 1 }] }, 0),
    "invalid",
  );
});

function make() {
  let serial = 0;
  const samples = (n) =>
    Array.from({ length: n }, (_, slot) => ({
      slot,
      status: "ok",
      ms: 20,
      dispatchMs: 1,
      queueMs: 2,
      executionMs: 11,
      totalMs: 14,
      observed: slot % 8 < 4 ? "5050000" : "15050000",
      requestId:
        "b7d07cf8-eb6c-481a-8057-" + String(++serial).padStart(12, "0"),
    }));
  return [1, 2, 3].map((round) => {
    const rows = samples(4800);
    return {
      mode: "measure",
      trialId: "cab09556-1ead-420e-b7a4-46ec98c42ce7",
      round,
      startMs: (round - 1) * 660000,
      endMs: round * 660000,
      warmup: samples(480),
      warmupFailures: 0,
      warmupInvalid: false,
      ...score(rows, 600),
      samples: rows,
    };
  });
}

test("G11: recompute three complete rounds, reject mixed trials, short tests and forged summaries", async () => {
  const { verifyTrial } = await import("../scripts/embedded-load.mjs");
  assert.equal(verifyTrial(make()).passed, true);
  for (const edit of [
    (r) => r.pop(),
    (r) => r.reverse(),
    (r) => (r[1].startMs = 0),
    (r) => (r[0].endMs = 5000),
    (r) => (r[0].endMs = 659005),
    // All responses fit, but starting the next round immediately doubles
    // the offered rate during the last second.
    (r) => (r[0].endMs = 659220),
    (r) => (r[2].samples.at(-1).ms = 1500),
    (r) => (r[2].samples[0].requestId = r[0].warmup[0].requestId),
    (r) => (r[0].samples[0].observed = "15050000"),
    (r) => (r[0].samples[4].observed = "5050000"),
    (r) => (r[1].samples[0].observed = "not public"),
    (r) => delete r[0].samples[0].requestId,
    (r) => delete r[0].warmup[0].executionMs,
    (r) => (r[1].samples[1].totalMs = 25),
    (r) => (r[1].samples[1].executionMs = 15),
    (r) => (r[1].samples[1].queueMs = -1),
    (r) => (r[1].samples[1].queueMs = 0.5),
    (r) => r.forEach((item) => (item.mode = "rehearse")),
    (r) => (r[1].trialId = "changed"),
    (r) => (r[0].mode = "smoke"),
    (r) => r[1].samples.pop(),
    (r) => (r[0].p99 = 0),
    (r) => r[2].warmup.pop(),
    (r) => (r[1].samples[4].status = "isolation"),
    (r) => (r[0].warmup[1].status = "wrong"),
    (r) => (r[2].samples[40].dispatchMs = 21),
    (r) => (r[1].samples[3].extra = "unexpected"),
    (r) => (r[0].samples[5].status = ["ok"]),
  ]) {
    const rounds = make();
    edit(rounds);
    assert.throws(() => verifyTrial(rounds));
  }
  const rounds = make();
  rounds[1].samples[1].status = "isolation";
  rounds[1].samples[1].observed = "15050000";
  Object.assign(rounds[1], score(rounds[1].samples, 600));
  assert.equal(verifyTrial(rounds).passed, false);
  const pre = make();
  pre[0].warmup[0] = { slot: 0, status: "failed", ms: 20, dispatchMs: 1 };
  pre[0].warmupFailures++;
  assert.equal(verifyTrial(pre).passed, false);
});

test("G11: reconcile uncached calls, remove the setup cost and withhold ambiguous phase timings", async () => {
  const { uncachedCost } = await import("../scripts/embedded-load.mjs");
  const good = (slot) => ({ slot, status: "ok", ms: 20 });
  const reports = [
    {
      round: 1,
      startMs: 10,
      endMs: 2030,
      warmup: Array.from({ length: 8 }, (_, i) => good(i)),
      samples: Array.from({ length: 16 }, (_, i) => good(i)),
    },
  ];
  const snapshot = (calls, elapsedMs) => ({
    elapsedMs,
    executions: 96 + calls,
    rows: 96 + calls,
    executionMs: 800 + 2.25 * calls,
    dealloc: 0,
    reset: "2026-01-01T00:00:00.000Z",
  });
  const series = [snapshot(0, 15), snapshot(8, 300), snapshot(24, 2160)];
  const result = (data = series) => uncachedCost(reports, data);
  assert.deepEqual(result(), {
    executions: 24,
    executionMs: 54,
    phases: [
      {
        round: 1,
        warmup: { executions: 8, executionMs: 18 },
        measured: { executions: 16, executionMs: 36 },
      },
    ],
  });
  assert.equal(
    result([series[0], series[2]]).phases[0].measured.executionMs,
    null,
  );
  reports[0].warmup[7].ms = 1010;
  assert.equal(result().phases[0].warmup.executionMs, null);
  assert.equal(result().phases[0].measured.executionMs, null);
  for (const patch of [
    { dealloc: 1 },
    { reset: "2026-02-01T00:00:00.000Z" },
    { rows: 95 },
    { executionMs: 0 },
    { elapsedMs: 600 },
    { extra: "unexpected" },
    { executions: 119, rows: 119 },
    { executions: 121, rows: 121 },
  ])
    assert.throws(() =>
      result([...series.slice(0, 2), { ...series[2], ...patch }]),
    );
  assert.throws(() => result([]));
  reports[0].samples[2].status = "timeout";
  assert.equal(result().phases, null);
  reports[0].samples[2].status = "missed";
  assert.throws(() => result());
});

test("G11: never persist arbitrary data or accept a request ID unrelated to the HTTP response", async (t) => {
  const { round } = await import("../scripts/embedded-load.mjs");
  const { randomUUID } = await import("node:crypto");
  let i = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const n = i++;
    const requestId = randomUUID();
    const total =
      n === 0
        ? "unexpected-private-value"
        : n === 1
          ? "15050000"
          : n < 4
            ? "5050000"
            : "15050000";
    return Response.json(
      {
        columns: ["total"],
        rows: [{ total }],
        rowCount: 1,
        truncated: false,
        execution: {
          requestId: n === 2 ? "unexpected-private-id" : requestId,
          queueMs: 0,
          executionMs: 0,
          totalMs: 0,
        },
      },
      { headers: { "x-request-id": n === 3 ? randomUUID() : requestId } },
    );
  });
  const start = performance.now();
  const result = await round(
    {
      tokens: Array.from({ length: 8 }, () => randomUUID()),
      id: "fixture",
      baseUrl: "https://example.test",
      origin: "https://load.example.test",
    },
    1,
    0,
  );
  assert.ok(
    performance.now() - start >= 1000,
    "Hold the full final scheduling interval",
  );
  assert.equal(result.counts.ok, 4);
  assert.equal(result.counts.invalid, 2);
  assert.equal(result.counts.wrong, 1);
  assert.equal(result.counts.isolation, 1);
  assert.equal(result.samples[1].observed, "15050000");
  assert.doesNotMatch(JSON.stringify(result), /unexpected-private/);
});

test("G11: file verification binds the cost receipt and reports only safe failure locations", async (t) => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { spawnSync } = await import("node:child_process");
  const dir = await mkdtemp(join(tmpdir(), "fb-trial-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prefix = join(dir, "reports"),
    cost = join(dir, "counters.jsonl");
  const reports = make();
  const save = async () =>
    Promise.all(
      reports.map((r) =>
        writeFile(prefix + "-" + r.round + ".json", JSON.stringify(r)),
      ),
    );
  const run = (cmd = "verify") =>
    spawnSync(
      process.execPath,
      ["scripts/embedded-load.mjs", cmd, prefix, cost],
      { encoding: "utf8" },
    );
  const counters = (trialId) =>
    writeFile(
      cost,
      [
        { trialId },
        ...[0, 15840].map((n) => ({
          executions: n,
          executionMs: n * 4,
          rows: n,
          elapsedMs: n * 130,
          dealloc: 0,
          reset: "2026-01-01T00:00:00.000Z",
        })),
      ]
        .map((r) => JSON.stringify(r))
        .join("\n"),
    );
  await save();
  await counters("other-trial");
  assert.equal(run().status, 2);
  await counters(reports[0].trialId);
  const ok = run();
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).database.executions, 15840);
  reports[1].samples[6].observed = "private-database-value";
  await save();
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /round 2 measurement slot 6/);
  assert.doesNotMatch(invalid.stderr, /private-database-value/);
  reports[1].samples[6].observed = "5050000";
  reports[1].samples[6].status = "isolation";
  Object.assign(reports[1], score(reports[1].samples, 600));
  await save();
  assert.equal(run().status, 1);
  reports.forEach((r) => (r.mode = "rehearse"));
  await save();
  assert.equal(run().status, 2);
  assert.equal(run("verify-rehearsal").status, 1);
});
