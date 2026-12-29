import test from "node:test";
import assert from "node:assert/strict";
import { start, deliver, estimate, workspaces, limit } from "./gateway.mjs";

const [workspace, other] = workspaces;
const send = (s, kind, model = "Swift") =>
  deliver(s, { workspace, kind, model });
test("Each new model call is billable, replay keeps the original occurrence", () => {
  const s = start(),
    first = send(s, "request"),
    replayed = send(first, "replay", "Ember"),
    next = send(replayed, "request");
  const row = first[workspace].rows.at(-1);
  assert.equal(estimate(row), 0.08);
  assert.deepEqual(replayed[workspace].rows.at(-1), row);
  assert.notEqual(next[workspace].rows.at(-1).id, row.id);
  assert.equal(
    new Set(next[workspace].rows.map((r) => r.id)).size,
    s[workspace].rows.length + 2,
  );
  assert.equal(next[other], s[other]);
  assert.deepEqual(send(next, "reset"), s);
});
test("Invalid inputs and unbounded simulation are rejected", () => {
  assert.throws(
    () => deliver(start(), { workspace: "other", kind: "replay" }),
    /workspace/,
  );
  assert.throws(() => send(start(), "request", "missing"), /model/);
  let s = start();
  for (let i = 0; i < limit; i++) s = send(s, "replay");
  assert.throws(() => send(s, "replay"), /Reset/);
});
