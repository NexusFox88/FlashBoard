import assert from "node:assert/strict";
import { report as native } from "./native.mjs";
import { dashboard, report as sdk } from "./sdk.mjs";
import { stats, conflict, revoke } from "./orders.mjs";

const december = { from: "2026-12-01", to: "2027-01-01" };
const expected = {
  revenue: 12000,
  count: 3,
  costs: 8600,
  missing: 1,
  free: 0,
  eligible: 10000,
  profit: 1400,
  margin: 0.14,
  byRegion: [
    { region: "East", revenue: 2000 },
    { region: "West", revenue: 10000 },
  ],
};
for (const report of [native, sdk]) {
  const before = stats.reads;
  assert.deepEqual(await report("Ada", december), expected);
  assert.equal(stats.reads - before, 1);
  assert.equal(
    (await report("Ada", { ...december, region: "East" })).margin,
    null,
  );
  assert.equal((await report("Ada", { from: "2027-01-01" })).free, 1);
  assert.equal(
    (await report("Ada", { ...december, product: "Basic" })).margin,
    0.5,
  );
  assert.deepEqual(
    await report("Ada", { ...december, product: "Basic", detail: true }),
    [
      { id: "1", amount: 1000, cost: 500 },
      { id: "3", amount: 2000, cost: null },
    ],
  );
  assert.equal((await report("Bob")).revenue, 700);
  const reads = stats.reads;
  for (const query of [
    { team: "b" },
    { from: "2026-02-29" },
    { product: 3 },
    { detail: true, columns: ["private_note"] },
  ])
    await assert.rejects(report("Ada", query));
  assert.equal(stats.reads, reads);
}

// With a new React view there is no need to translate the legacy JSON format.
const filters = [{ field: "day", op: "lt", value: december.to }];
const ctx = { viewer: "Ada" };
const single = await dashboard.run(ctx, { filters, chartId: "byRegion" });
assert.equal(single.charts.length, 1);
assert.deepEqual(single.charts[0].data.rows, expected.byRegion);
assert.equal((await dashboard.run(ctx, { filters })).charts.length, 9);
const records = await dashboard.run(ctx, {
  filters: [...filters, { field: "region", op: "eq", value: "East" }],
  drill: { chartId: "byRegion" },
});
assert.deepEqual(records.charts[0].data.rows, [
  { id: "3", amount: 2000, cost: null },
]);
const { explanation } = (
  await dashboard.run(ctx, { filters, chartId: "margin" })
).charts[0];
assert.deepEqual(
  [
    explanation.numerator,
    explanation.denominator,
    explanation.included,
    explanation.excluded,
    explanation.duplicates,
  ],
  [1400, 10000, 2, 1, 1],
);
const priced = await dashboard.run(ctx, {
  filters,
  drill: { chartId: "margin" },
});
assert.deepEqual(
  priced.charts[0].data.rows.map((row) => row.id),
  ["1", "2"],
);
revoke("Bob");
const reads = stats.reads;
for (const report of [native, sdk])
  await assert.rejects(report("Bob", { detail: true }));
assert.equal(stats.reads, reads);
conflict();
for (const report of [native, sdk]) await assert.rejects(report("Ada"));
console.log(
  "Both reports agree on 8 metrics, 14% margin, filters, details, revocation and conflicts.",
);
