import assert from "node:assert/strict";
export function compareOperations(off, on) {
  assert.ok(off.passed && on.passed);
  assert.notEqual(off.trialId, on.trialId);
  assert.equal(off.rounds.length, 3);
  assert.equal(on.rounds.length, 3);
  return on.rounds.map((r, i) => {
    const baseline = off.rounds[i];
    assert.equal(r.round, baseline.round);
    assert.ok(
      r.p95 <= baseline.p95 * 1.1,
      "G14 p95 regression in round " + r.round,
    );
    return { round: r.round, off: baseline.p95, on: r.p95 };
  });
}
