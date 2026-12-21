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

test("G11: recompute three complete rounds, reject mixed trials, short tests and forged summaries", async () => {
  const { verifyTrial } = await import("../scripts/embedded-load.mjs");
  const samples = (n) =>
    Array.from({ length: n }, (_, slot) => ({
      slot,
      status: "ok",
      ms: 20,
      dispatchMs: 1,
    }));
  const make = () =>
    [1, 2, 3].map((round) => {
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
  assert.equal(verifyTrial(make()).passed, true);
  for (const edit of [
    (r) => r.pop(),
    (r) => r.reverse(),
    (r) => (r[1].startMs = 0),
    (r) => (r[0].endMs = 5000),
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
  Object.assign(rounds[1], score(rounds[1].samples, 600));
  assert.equal(verifyTrial(rounds).passed, false);
  const pre = make();
  pre[0].warmup[0].status = "failed";
  pre[0].warmupFailures++;
  assert.equal(verifyTrial(pre).passed, false);
});
