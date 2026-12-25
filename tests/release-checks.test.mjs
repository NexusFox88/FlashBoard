import assert from "node:assert/strict";
import test from "node:test";
import { verifyRuns } from "../scripts/check-release-runs.mjs";
test("only green workflow IDs belonging to the signed commit count", () => {
  const receipt = { gate: "G00", sha: "example", ids: ["1", "2", "3", "4"] };
  const rows = ["verify", "upstream", "onboarding", "docs"].map((name, i) => ({
    id: i + 1,
    path: ".github/workflows/" + name + ".yml",
    head_sha: "example",
    status: "completed",
    conclusion: "success",
  }));
  verifyRuns(receipt, rows);
  for (const patch of [
    { head_sha: "other" },
    { status: "queued" },
    { conclusion: "cancelled" },
    { path: "duplicate" },
  ])
    assert.throws(() =>
      verifyRuns(receipt, [{ ...rows[0], ...patch }, ...rows.slice(1)]),
    );
  assert.throws(
    () =>
      verifyRuns(receipt, [
        ...rows,
        { ...rows[0], path: ".github/workflows/showcase.yml", id: 5 },
      ]),
    /showcase/,
  );
});

test("G12 evidence rejects altered permissions, retries, amounts and incomplete refusal matrices", async () => {
  const { verifyReview } = await import("../scripts/check-review-evidence.mjs");
  // Generated inputs exercise the validator without committing client transcripts.
  const history = ["cli", "cli", "mcp", "api"].map((channel, i) => ({
    channel,
    draftId: "d" + i,
    published: "p" + i,
    rolledBack: "r" + i,
    versions: [2 * i + 1, 2 * i + 2, 2 * i + 3],
    iframe: [
      [1200, 460],
      [1130, 460],
      [1200, 460],
    ],
    revoked: true,
    staleDenied: true,
    retryCreated: 0,
  }));
  const actions =
    "propose verify publish propose verify invalidate publish verify publish rollback"
      .split(" ")
      .map((command) => ({ command, result: {} }));
  actions[2].result.blocked = "REVIEW_FAILED";
  actions[6].result.blocked = "REVIEW_SUITE_CHANGED";
  actions[8].result.published = history[0].published;
  actions[9].result.rolledBack = history[0].rolledBack;
  const checks = [];
  for (const tenant of ["alpha", "beta"])
    for (const role of ["support", "finance"])
      for (const operation of ["summary", "details", "csv"]) {
        const status =
          role === "support" && operation !== "summary" ? "denied" : "pass";
        checks.push({ tenant, role, operation, live: status, draft: status });
      }
  const amounts = { alpha: [1200, 1130], beta: [460, 460] };
  const original = {
    history,
    codex: { version: "codex-cli fixture", actions },
    report: {
      passed: true,
      impact: ["statement", "total", "trend"],
      amounts,
      expected: structuredClone(amounts),
      checks,
    },
    faults: Object.fromEntries(
      ["repeated", "pending", "beta_error", "supportExport"].map((k) => [
        k,
        { failures: [k] },
      ]),
    ),
    denials: [
      "REVIEW_REQUIRED",
      "REVIEW_FAILED",
      "REVIEW_EXPIRED",
      "REVIEW_ENVIRONMENT_CHANGED",
      "REVIEW_POLICY_CHANGED",
      "REVIEW_SUITE_CHANGED",
      "REVIEW_SNAPSHOT_UNPROVEN",
      "REVIEW_SNAPSHOT_CHANGED",
      "REVIEW_SEPARATION_REQUIRED",
      "REVIEW_DRAFT_CHANGED",
      "REVISION_CONFLICT",
    ].map((code) => ({ cli: code, mcp: code, api: code })),
    releasesAfterDenials: 0,
    blockedDirectWrites: ["update", "delete", "restore"],
    concurrent: { commits: 1, conflict: "REVISION_CONFLICT" },
    revokedVerifierBlocked: true,
  };
  verifyReview(original);
  for (const corrupt of [
    (r) => r.history[2].retryCreated++,
    (r) =>
      (r.report.checks.find(
        (c) => c.role === "support" && c.operation === "csv",
      ).draft = "pass"),
    (r) => r.report.amounts.beta[1]--,
    (r) => r.denials.pop(),
    (r) => (r.revokedVerifierBlocked = false),
  ]) {
    const altered = structuredClone(original);
    corrupt(altered);
    assert.throws(() => verifyReview(altered));
  }
});

import { compareOperations } from "../scripts/check-operations-evidence.mjs";
test("G14 rejects a regression in any one round or a reused control", () => {
  const off = {
    trialId: "a",
    passed: true,
    rounds: [1, 2, 3].map((round) => ({ round, p95: 100 })),
  };
  const on = { ...structuredClone(off), trialId: "b" };
  assert.throws(() => compareOperations(off, off));
  on.rounds[1].p95 = 110;
  assert.equal(compareOperations(off, on).length, 3);
  on.rounds[1].p95 = 111;
  assert.throws(() => compareOperations(off, on), /round 2/);
});

import { isPrivatePath } from "../scripts/check-public-files.mjs";
test("private records stay out of the release tree", () => {
  for (const path of [
    "GOAL.md",
    "docs/a_PLAN.md",
    "docs/Roadmap.mdx",
    "internal/a.txt",
    "docs/acceptance/trial.json",
    "docs/acceptance/nested/trial.sql",
  ])
    assert.equal(isPrivatePath(path), true, path);
  for (const path of [
    "docs/acceptance/fixture.sql",
    "docs/TESTING.md",
    "scripts/prepare-public-gates.sh",
  ])
    assert.equal(isPrivatePath(path), false, path);
});
