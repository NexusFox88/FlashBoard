import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  suite,
  verifyExercise,
  verifyPair,
} from "../scripts/acceptance-evidence.mjs";
// Synthetic input for testing the repair validator. No client run is recorded here.
const scope = {
  modified: ["semanticView.orders"],
  affected: ["dashboard.one", "dashboard.two"],
};
const review = [
  { command: "validate", result: { valid: true } },
  {
    command: "plan",
    result: {
      ...scope,
      environment: "test",
      readOnly: true,
      added: [],
      proposedDeletes: [],
    },
  },
  { command: "preview", result: { ...scope, status: "preview" } },
];
const asset = "analytics/semanticView.orders.json";
const codex = {
  agent: "codex",
  version: "codex-fixture",
  mode: "controlled",
  startedWithEmptyProject: true,
  assertionsSha256: createHash("sha256").update(suite).digest("hex"),
  publisher: "separate fixture operator",
  result: ["published", "rolledBack"],
  diff: [
    "diff --git a/" + asset + " b/" + asset,
    "--- a/" + asset,
    "+++ b/" + asset,
    '-      "op": "min"',
    '+      "op": "max"',
  ].join("\n"),
  actions: [
    { command: "pull", result: { environment: "test" } },
    ...review,
    {
      command: "test",
      result: {
        exitCode: 1,
        passed: 0,
        failures: [
          {
            id: "largest-order",
            asset: "dashboard.one",
            reason: "AMOUNT",
            path: "rows.0.revenue",
            actual: "below reference",
            requestId: "fixture-request",
          },
        ],
      },
    },
    ...review,
    { command: "test", result: { exitCode: 0, passed: 1, failures: [] } },
  ],
};
test("Validate the repair fixture and reject incomplete or altered repairs", () => {
  verifyExercise(codex, "codex");
  for (const edit of [
    (x) => x.actions.splice(4, 1),
    (x) => x.actions.splice(5, 1),
    (x) => (x.actions[4].result.failures[0].reason = "TIMEOUT"),
    (x) => (x.actions.at(-1).result.exitCode = 1),
    (x) => x.actions.push({ command: "apply" }),
    (x) => (x.assertionsSha256 = "d".repeat(64)),
    (x) => (x.diff += "\n+extra"),
    (x) => (x.diff = x.diff.replace("max", "sum")),
    (x) => (x.publisher = "agent"),
    (x) => x.result.pop(),
  ]) {
    const x = structuredClone(codex);
    edit(x);
    assert.throws(() => verifyExercise(x, "codex"));
  }
});
test("Require independent runs, even if one has been relabelled", () => {
  assert.throws(() => verifyPair(codex, codex));
  // In-memory parser fixture only. Never write synthetic reports to the evidence directory.
  const stub = {
    ...structuredClone(codex),
    agent: "claude",
    version: "1.0.0 (Claude Code)",
  };
  assert.throws(() => verifyPair(codex, stub));
  stub.actions[4].result.failures[0].requestId =
    "9a60cc9a-2ddd-45e8-8550-c169c7f603fa";
  verifyPair(codex, stub);
});
