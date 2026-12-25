import test from "node:test";
import assert from "node:assert/strict";
import { bindStatementSymbols } from "../apps/server/src/data/statement-bindings.js";

test("portable binding boundaries preserve repeated/out-of-order slots and SQL literals", () => {
  const text =
    "SELECT '%s $1 ? :a 10%' AS literal, fb_slot_2 + fb_slot_1 + fb_slot_2 AS total";
  const statement = bindStatementSymbols(
    { text, values: [3, 7], limit: 1 },
    "fb_slot_",
    (i) => `$${i}`,
  );
  assert.equal(
    statement.text,
    "SELECT '%s $1 ? :a 10%' AS literal, $1 + $2 + $1 AS total",
  );
  assert.deepEqual(statement.values, [7, 3]);
  assert.deepEqual(statement.bindings, {
    segments: [
      "SELECT '%s $1 ? :a 10%' AS literal, ",
      " + ",
      " + ",
      " AS total",
    ],
    values: [7, 3, 7],
  });
  const empty = bindStatementSymbols(
    { text: "SELECT '%s $1 ?'", values: [], limit: 1 },
    "fb_slot_",
    () => "?",
  );
  assert.deepEqual(empty.bindings, {
    segments: ["SELECT '%s $1 ?'"],
    values: [],
  });
  assert.throws(() =>
    bindStatementSymbols(
      { text: "SELECT fb_slot_3", values: [1], limit: 1 },
      "fb_slot_",
      () => "?",
    ),
  );
});
