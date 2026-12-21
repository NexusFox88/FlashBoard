import test from "node:test";
import assert from "node:assert/strict";
import { scoreOnboarding } from "../scripts/score-onboarding.mjs";
// Synthetic boundary inputs for the scorer only. Never count as user evidence.
function fixture() {
  return {
    release: "0.3.0",
    attempts: Array.from({ length: 5 }, (_, i) => ({
      release: "0.3.0",
      sequence: i + 1,
      project: "p" + i,
      participant: "u" + i,
      evidence: "log" + i,
      agent: i < 2 ? "codex" : "claude-code",
      databaseVersion: "17.1",
      database: i < 2 ? "postgres" : "mysql",
      firstAttempt: true,
      publicOnly: true,
      unassisted: true,
      unauthorized: false,
      undetectedMismatch: false,
      dataLoss: false,
      demo: 300,
      source: 900,
      embed: 1800,
      blocker: null,
    })),
  };
}
test("U01 counts the same users across milestones and keeps dropouts", () => {
  const r = fixture();
  r.attempts[0].embed = null;
  assert.equal(scoreOnboarding(r).completed, 4);
  assert.equal(scoreOnboarding(r).passed, true);
  r.attempts[1].demo = 301;
  const failed = scoreOnboarding(r);
  assert.deepEqual(failed.milestones, { demo: 4, source: 5, embed: 4 });
  assert.equal(failed.completed, 3);
  assert.equal(failed.passed, false);
});
test("U01 blocks critical outcomes and repeated friction and rejects substituted samples", () => {
  for (const key of ["unauthorized", "undetectedMismatch", "dataLoss"]) {
    const r = fixture();
    r.attempts[4][key] = true;
    assert.equal(scoreOnboarding(r).passed, false);
  }
  const r = fixture();
  r.attempts[0].blocker = r.attempts[1].blocker = "install";
  assert.deepEqual(scoreOnboarding(r).fixFirst, ["install"]);
  for (const patch of [
    { release: "0.3.1" },
    { participant: "u1" },
    { project: "p1" },
    { sequence: 3 },
    { demo: -1 },
    { source: 299 },
    { agent: "claude-code" },
  ]) {
    const changed = fixture();
    Object.assign(changed.attempts[0], patch);
    assert.throws(() => scoreOnboarding(changed), /Invalid U01 report/);
  }
});

test("U01 detects aliases, case-only substitutions and multiple blockers per person", () => {
  for (const [one, two] of [
    ["Postgres", "PostgreSQL"],
    ["sqlite", "SQLITE3"],
    ["MS-SQL", "sqlserver"],
  ]) {
    const r = fixture();
    r.attempts.forEach((a, i) => (a.database = i ? one : two));
    assert.throws(() => scoreOnboarding(r), /database mix/);
  }
  for (const key of ["project", "participant", "evidence"]) {
    const r = fixture();
    r.attempts[1][key] = r.attempts[0][key].toUpperCase();
    assert.throws(() => scoreOnboarding(r), /Invalid U01 report/);
  }
  const r = fixture();
  r.attempts[0].blockers = ["login", "login", "image"];
  assert.equal(scoreOnboarding(r).passed, true);
  r.attempts[3].blocker = "Login";
  assert.deepEqual(scoreOnboarding(r).fixFirst, ["login"]);
  r.attempts[3].blocker = null;
  r.attempts[2].missingEvidence = true;
  r.attempts[1].source = 901;
  r.attempts[3].source = 902;
  const score = scoreOnboarding(r);
  assert.equal(score.completed, 2);
  assert.deepEqual(score.fixFirst, ["source"]);
});
