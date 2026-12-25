import test from "node:test";
import assert from "node:assert/strict";
import { verifyAudit } from "../scripts/discovery-audit.mjs";

test("an old pass, a missing result or disagreement cannot clear the discovery monitor", () => {
  const changed = "2026-12-22T18:24:17+08:00";
  const statuses = { "agent-trust-hub": "Pass", socket: "Pass", snyk: "Pass" };
  const pass = {
    status: "pass",
    auditedAt: "2026-12-22T10:25:30.382854+00:00",
  };
  verifyAudit(statuses, pass, changed);
  for (const audit of [
    undefined,
    { status: "pass" },
    { ...pass, status: "fail" },
    { ...pass, auditedAt: "2026-12-22T10:15:30Z" },
  ])
    assert.throws(() => verifyAudit(statuses, audit, changed));
  for (const key of Object.keys(statuses))
    for (const value of ["Fail", "Pending", "Warn", undefined])
      assert.throws(() =>
        verifyAudit({ ...statuses, [key]: value }, pass, changed),
      );
});
