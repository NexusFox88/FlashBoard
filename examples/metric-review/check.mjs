// Run one candidate against the independent ledger. Never publish a release.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { verify } from "./verify.mjs";

const field = process.env.REVENUE_FIELD;
if (!["pending", "net"].includes(field)) {
  throw new Error("Set REVENUE_FIELD to pending or net");
}

const f = await fixture();
try {
  const result = await verify(f, await f.create(field));
  assert.equal(result.checks.length, 12);
  for (const check of result.checks) {
    const name = [check.tenant, check.role, check.operation].join("/");
    await test(name, () => {
      const failures = result.failures.filter((line) =>
        line.startsWith(name + "/"),
      );
      assert.deepEqual(failures, [], failures.join(", "));
    });
  }
  if (!result.passed) process.exitCode = 1;
} finally {
  await f.dispose();
}
