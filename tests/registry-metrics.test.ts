import test from "node:test";
import assert from "node:assert/strict";
import { conversions } from "../examples/components/funnel";
import { retention } from "../examples/components/cohort";
import { monthly } from "../examples/components/saas-overview";
import { sales } from "../examples/components/sales-analytics";
import { usage } from "../examples/components/usage-analytics";

test("Funnel requires ordered steps and distinct users, with separate denominators", () => {
  const steps = ["visit", "signup", "pay"];
  const events = ["A0", "A1", "A2", "A2", "B0", "B1", "C0", "D2", "D0"].map(
    ([user, i], n) => ({
      user,
      step: steps[Number(i)],
      at: new Date(1000 * n).toISOString(),
    }),
  );
  assert.deepEqual(
    conversions(steps, events.reverse()).map((r) => [r.count, r.step, r.total]),
    [
      [4, null, 100],
      [2, 50, 50],
      [1, 50, 25],
    ],
  );
  assert.deepEqual(
    conversions(steps, []).map((r) => r.total),
    [null, null, null],
  );
  assert.equal(conversions(steps, events.slice(0, 1))[2].step, null);
});
test("Retention uses the first signup, distinct users, UTC Mondays and completed weeks", () => {
  const events = ["A05", "B05", "A12", "C12", "A12", "A12", "B19"].map(
    (row, i) => ({
      user: row[0],
      at: "2026-01-" + row.slice(1),
      kind: [4, 5, 6].includes(i) ? ("active" as const) : ("signup" as const),
    }),
  );
  assert.deepEqual(retention(events, "2026-01-19"), [
    { start: "2026-01-05", users: 2, retained: 1 },
    { start: "2026-01-12", users: 1, retained: null },
  ]);
  assert.equal(retention(events, "2026-01-26")[1].retained, 0);
});
test("Only active MRR, unique requests and order facts count", () => {
  assert.equal(
    monthly([
      { id: "a", price: 30, interval: "month", active: true },
      { id: "b", price: 120, interval: "year", active: true },
      { id: "c", price: 25, interval: "month", active: false },
    ])?.total,
    40,
  );
  const a = { id: "a", units: 10 };
  assert.deepEqual(usage([a, a, { id: "b", units: 5 }]), {
    total: 15,
    count: 2,
  });
  assert.equal(usage([a, { ...a, units: 5 }]), null);
  assert.equal(usage([{ ...a, units: null }]), null);
  assert.deepEqual(
    sales([1600, 1400, 1000].map((amount, i) => ({ id: String(i), amount }))),
    { total: 4000, count: 3 },
  );
});
