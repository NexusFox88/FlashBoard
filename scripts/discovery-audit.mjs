import assert from "node:assert/strict";

export function verifyAudit(statuses, audit, changedAt) {
  for (const key of ["agent-trust-hub", "socket", "snyk"]) {
    assert.equal(
      statuses[key],
      "Pass",
      key + ": " + (statuses[key] ?? "missing"),
    );
  }
  assert.equal(audit?.status, "pass", "Snyk API missing or non-passing");
  assert(
    Date.parse(audit.auditedAt) >= Date.parse(changedAt),
    "Snyk audit missing a valid timestamp or predating the latest Skill change",
  );
}
