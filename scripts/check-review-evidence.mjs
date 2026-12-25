import assert from "node:assert/strict";
export function verifyReview(r) {
  assert.match(r.codex.version, /^codex-cli /);
  const steps = r.codex.actions;
  assert.equal(
    steps.map((x) => x.command).join(" "),
    "propose verify publish propose verify invalidate publish verify publish rollback",
  );
  assert.equal(steps[2].result.blocked, "REVIEW_FAILED");
  assert.equal(steps[6].result.blocked, "REVIEW_SUITE_CHANGED");
  assert.equal(steps[8].result.published, r.history[0].published);
  assert.equal(steps[9].result.rolledBack, r.history[0].rolledBack);
  assert.deepEqual(
    r.history.map((x) => x.channel),
    ["cli", "cli", "mcp", "api"],
  );
  assert.equal(
    new Set(r.history.flatMap((h) => [h.draftId, h.published, h.rolledBack]))
      .size,
    12,
  );
  for (const [i, h] of r.history.entries()) {
    assert.deepEqual(h.versions, [2 * i + 1, 2 * i + 2, 2 * i + 3]);
    assert.deepEqual(h.iframe, [
      [1200, 460],
      [1130, 460],
      [1200, 460],
    ]);
    assert.ok(h.revoked && h.staleDenied && h.retryCreated === 0);
  }
  assert.equal(r.report.passed, true);
  assert.deepEqual(r.report.impact, ["statement", "total", "trend"]);
  assert.deepEqual(r.report.amounts, { alpha: [1200, 1130], beta: [460, 460] });
  assert.deepEqual(r.report.expected, r.report.amounts);
  assert.equal(r.report.checks.length, 12);
  for (const tenant of ["alpha", "beta"])
    for (const role of ["finance", "support"])
      for (const operation of ["summary", "details", "csv"]) {
        const check = r.report.checks.find(
          (x) =>
            x.tenant === tenant && x.role === role && x.operation === operation,
        );
        const expected =
          role === "support" && operation !== "summary" ? "denied" : "pass";
        assert.equal(check.live, expected);
        assert.equal(check.draft, expected);
      }
  for (const fault of ["repeated", "pending", "beta_error", "supportExport"])
    assert.ok(r.faults[fault].failures.length);
  const codes = [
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
  ];
  for (const channel of ["cli", "mcp", "api"])
    assert.deepEqual(r.denials.map((x) => x[channel]).sort(), codes.toSorted());
  assert.equal(r.releasesAfterDenials, 0);
  assert.deepEqual(r.blockedDirectWrites, ["update", "delete", "restore"]);
  assert.equal(r.concurrent.commits, 1);
  assert.ok(
    ["REVISION_CONFLICT", "RELEASE_GRAPH_CHANGED"].includes(
      r.concurrent.conflict,
    ),
  );
  assert.equal(r.revokedVerifierBlocked, true);
}
