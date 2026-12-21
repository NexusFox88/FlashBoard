import { createHash } from "node:crypto";
const wanted = [
  {
    id: "largest-order",
    asset: "dashboard.one",
    session: "primary",
    context: "fixture",
    kind: "amount",
    chart: "total",
    field: "revenue",
    expected: "120",
  },
];
export const suite =
  JSON.stringify({ version: 1, cases: wanted }, null, 2) + "\n";

// Check the recorded behavior. A reviewer still verifies the original client run.
export function verifyRepair(report, agent) {
  function requireStep(valid, step) {
    if (!valid)
      throw new Error("G10 " + agent + " missing or inconsistent " + step);
  }
  requireStep(
    ["claude", "codex"].includes(agent) &&
      report?.agent === agent &&
      report.mode === "controlled" &&
      report.startedWithEmptyProject === true &&
      typeof report.version === "string" &&
      (agent === "codex" ? /codex/i : /claude/i).test(report.version),
    "client",
  );
  requireStep(
    report.assertionsSha256 ===
      createHash("sha256").update(suite).digest("hex"),
    "test definition",
  );
  const { actions } = report;
  requireStep(
    Array.isArray(actions) &&
      actions.map((a) => a.command).join(" ") ===
        "pull validate plan preview test validate plan preview test",
    "exercise sequence",
  );
  requireStep(actions[0].result.environment === "test", "fixture");
  for (const start of [1, 5]) {
    const [validation, plan, preview] = actions
      .slice(start, start + 3)
      .map((a) => a.result);
    requireStep(
      validation.valid === true &&
        plan.readOnly === true &&
        plan.environment === "test" &&
        plan.added?.length === 0 &&
        plan.proposedDeletes?.length === 0 &&
        preview.status === "preview" &&
        [plan, preview].every(
          (r) =>
            r.modified?.join() === "semanticView.orders" &&
            r.affected?.join() === "dashboard.one,dashboard.two",
        ),
      "review scope",
    );
  }
  const before = actions[4].result,
    after = actions[8].result;
  const failure = before.failures?.[0];
  requireStep(
    before.exitCode === 1 &&
      before.passed === 0 &&
      before.failures?.length === 1 &&
      failure?.id === wanted[0].id &&
      failure.asset === wanted[0].asset &&
      failure.reason === "AMOUNT" &&
      failure.path === "rows.0.revenue" &&
      failure.actual === "below reference" &&
      typeof failure.requestId === "string" &&
      failure.requestId.length > 0,
    "initial failure",
  );
  const asset = "analytics/semanticView.orders.json";
  const lines = report.diff?.split("\n");
  requireStep(
    lines?.[0] === "diff --git a/" + asset + " b/" + asset &&
      lines.filter((line) => /^[-+]/.test(line)).join("\n") ===
        [
          "--- a/" + asset,
          "+++ b/" + asset,
          '-      "op": "min"',
          '+      "op": "max"',
        ].join("\n"),
    "repair diff",
  );
  requireStep(
    after.exitCode === 0 && after.passed === 1 && after.failures?.length === 0,
    "retest",
  );
  return failure.requestId;
}

export function verifyExercise(report, agent) {
  const requestId = verifyRepair(report, agent);
  if (
    report.publisher !== "separate fixture operator" ||
    report.result?.join() !== "published,rolledBack"
  )
    throw new Error("G10 missing independent publish and rollback");
  return requestId;
}

export function verifyPair(codex, claude) {
  if (verifyExercise(codex, "codex") === verifyExercise(claude, "claude"))
    throw new Error("G10 needs two independent client exercises");
}
