import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { createClient } from "@flash_board/client";
import { releaseFixture } from "./project-release-fixture.mjs";

const current = { start: "2026-03-10", end: "2026-03-11" },
  previous = { start: "2026-03-09", end: "2026-03-10" };
const total = { field: "amount", op: "sum", as: "amount" };
const filters = [{ field: "id", op: "eq", value: 1 }];
const base = { asset: "dashboard.one", session: "primary", context: "fixture" };
const suite = [
  { kind: "amount", chart: "total", field: "revenue", expected: "240" },
  {
    kind: "ratio",
    chart: "rates",
    field: "average",
    numerator: "amount",
    denominator: "orders",
  },
  { kind: "distinct", chart: "rates", field: "orders", expected: "2" },
  { kind: "null", chart: "rates", field: "empty_rate" },
  { kind: "columns", chart: "details", columns: ["id", "amount"] },
  {
    kind: "comparison",
    chart: "compare",
    field: "amount__previous",
    expected: "60",
    current,
    previous,
  },
  {
    kind: "isolation",
    chart: "one",
    field: "amount",
    expected: "240",
    otherSession: "secondary",
    otherContext: "other",
    sharedId: "id",
    otherExpected: "199998",
  },
].map((c) => ({ ...base, ...c, id: c.kind }));
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const save = async (path, data) => writeFile(path, JSON.stringify(data));
const options = { skip: !process.env.SQL_PYTHON, timeout: 120000 };
async function candidate(
  t,
  fault,
  { secondaryTenant = "beta", checks = suite } = {},
) {
  const f = await releaseFixture(undefined, undefined, secondaryTenant);
  t.after(f.dispose);
  const boardPath = f.local("dashboard.one.json");
  const d = await json(boardPath);
  const add = (id, query) =>
    d.charts.push({
      id,
      type: "table",
      title: id,
      query: { datasetId: "dataset.sales", ...query },
    });
  add("rates", {
    metrics: [
      total,
      { field: "id", op: "count_distinct", as: "orders" },
      {
        op: "count",
        as: "zero",
        filters: [{ field: "id", op: "eq", value: 0 }],
      },
    ],
    ratios: [
      {
        numerator: "amount",
        denominator: "orders",
        as: "average",
        ...(fault === "formula" ? { scale: 100 } : {}),
      },
      { numerator: "amount", denominator: "zero", as: "empty_rate" },
    ],
  });
  add("details", {
    dimensions: ["id", "amount", ...(fault === "columns" ? ["tenant"] : [])],
  });
  add("one", { dimensions: ["id"], metrics: [total], filters });
  add("compare", {
    metrics: [total],
    comparison: {
      range: {
        field: "day",
        type: "date",
        timezone: "UTC",
        range: { kind: "absolute", ...current },
      },
      baseline: {
        kind: "absolute",
        ...(fault === "comparison"
          ? { start: "2026-03-08", end: "2026-03-09" }
          : previous),
      },
    },
  });
  await save(boardPath, d);
  if (fault === "join" || fault === "isolation") {
    const sql =
      fault === "join"
        ? "SELECT a.id,a.amount*2 AS amount,a.tenant,a.day FROM sales a JOIN sales b ON a.id=b.id WHERE a.tenant=:tenant"
        : "SELECT a.id,b.amount*2 AS amount,a.tenant,a.day FROM sales a JOIN sales b ON a.id=b.id AND a.tenant<>b.tenant WHERE a.tenant=:tenant";
    await writeFile(f.local("dataset.sales.sql"), sql);
  }
  await save(f.local("acceptance.json"), { version: 1, cases: checks });
  const review = await f.preview();
  const beta = await createClient({
    baseUrl: f.baseUrl,
    token: f.secondary.token,
  }).createProjectPreview(review.draftId, {
    expectedVersion: 1,
    dashboardId: f.boards[0].id,
    validation: { [f.ds.id]: { identity: { tenant: secondaryTenant } } },
  });
  const path = join(f.dir, "private-context.json"),
    config = await json(path);
  const other = {
    ...config.expected.fixture,
    tenant: "beta",
    identity: "beta-reviewer",
  };
  config.expected.other = other;
  config.sessions.secondary = {
    context: other,
    token: beta.token,
    origin: f.baseUrl,
  };
  await save(path, config);
  return { f, review, config, path };
}
test(
  "G10: seven scoped comparisons and recovery have positive and negative controls",
  options,
  async (t) => {
    const { f, review, config, path } = await candidate(t);
    const checks = f.local("acceptance.json");
    const run = () => f.cli(f.editor.token, ["test"]);
    const ok = await run();
    assert.equal(ok.passed, 7);
    const bad = suite.map((c) => {
      if (c.kind === "ratio") return { ...c, denominator: "amount" };
      if (c.kind === "null") return { ...c, field: "orders" };
      if (c.kind === "columns") return { ...c, columns: ["id"] };
      if (c.kind === "comparison") return { ...c, previous: current };
      if (c.kind === "isolation") return { ...c, otherExpected: "0" };
      return { ...c, expected: "0" };
    });
    await save(checks, { version: 1, cases: bad });
    await assert.rejects(run(), (e) => {
      assert.equal(e.code, 1);
      assert.deepEqual(
        JSON.parse(e.stdout).failures.map((c) => c.id),
        bad.map((c) => c.id),
      );
      return true;
    });
    await save(checks, { version: 1, cases: suite });
    const args = ["test", "review.json", review.sha256];
    await f.cli(f.publisher.token, ["apply", ...args]);
    await f.cli(f.publisher.token, ["rollback", ...args]);
    config.sessions.primary.token = (
      await f.admin.createEmbed(f.boards[0].id, f.policy)
    ).token;
    await save(path, config);
    const restored = {
      ...base,
      id: "recovery",
      chart: "total",
      kind: "restored",
      field: "revenue",
      expected: "150",
    };
    await save(checks, { version: 1, cases: [restored] });
    assert.equal((await run()).passed, 1);
    await save(checks, {
      version: 1,
      cases: [{ ...restored, expected: "240" }],
    });
    await assert.rejects(
      run(),
      (e) =>
        e.code === 1 && JSON.parse(e.stdout).failures[0].reason === "RESTORED",
    );
  },
);
const isolation = suite.find((c) => c.kind === "isolation");
for (const [label, secondaryTenant, overrides, field] of [
  [
    "two issuers mapped to one tenant",
    "alpha",
    { otherExpected: "240" },
    "otherSession.tenantScope",
  ],
  [
    "overlapping decimal ranges",
    "beta",
    { tolerance: "99879.0000000000000000" },
    "tolerance",
  ],
])
  test(
    "G10: isolation refuses " + label + " before querying or publishing",
    options,
    async (t) => {
      const { f, config, review } = await candidate(t, undefined, {
        secondaryTenant,
        checks: [{ ...isolation, ...overrides }],
      });
      const read = (s) => f.viewer(s.token).getDashboard(f.boards[0].id);
      const a = await read(config.sessions.primary);
      const b = await read(config.sessions.secondary);
      assert.notEqual(a.viewerScope, b.viewerScope);
      const left = a.preview.tenantScope,
        right = b.preview.tenantScope;
      assert.equal(left.dimension, right.dimension);
      assert.equal(left.member === right.member, secondaryTenant === "alpha");
      assert.doesNotMatch(JSON.stringify(left), /"alpha"|"tenant"/);
      const queries = async () =>
        (await f.admin.listRuns()).runs.filter((r) => r.actor === "embed")
          .length;
      const before = await queries();
      for (const [token, command] of [
        [f.editor.token, ["test"]],
        [f.publisher.token, ["apply", "test", "review.json", review.sha256]],
      ])
        await assert.rejects(f.cli(token, command), (e) => {
          assert.equal(e.code, 2);
          const [failure] = JSON.parse(e.stdout).failures;
          assert.equal(failure.path, field);
          assert.equal(failure.id, "isolation");
          assert.equal(failure.requestId, undefined);
          for (const marker of [left.dimension, left.member, right.member])
            assert.ok(!e.stdout.includes(marker));
          assert.doesNotMatch(e.stdout, /alpha|beta|199998|99879/);
          return true;
        });
      assert.equal(await queries(), before);
      assert.equal((await f.admin.listReleases()).length, 0);
    },
  );

test(
  "G10: disjoint decimal ranges pass, while an ordinary draft grant cannot establish tenant isolation",
  options,
  async (t) => {
    const { f, config, review, path } = await candidate(t, undefined, {
      checks: [
        {
          ...isolation,
          tolerance: "99878.9999999999999999",
        },
      ],
    });
    assert.equal((await f.cli(f.editor.token, ["test"])).passed, 1);
    const dashboardId = f.boards[0].id;
    const ordinary = await f.admin.createDraftEmbed(review.draftId, {
      expectedVersion: 1,
      dashboardId,
      policy: f.policy,
      validation: { [f.ds.id]: { identity: { tenant: "alpha" } } },
    });
    const board = await f.viewer(ordinary.token).getDashboard(dashboardId);
    assert.equal(board.preview.tenantScope, undefined);
    assert.equal((await f.admin.getDashboard(dashboardId)).preview, undefined);
    config.sessions.primary.token = ordinary.token;
    await save(path, config);
    await assert.rejects(f.cli(f.editor.token, ["test"]), (e) => {
      assert.equal(e.code, 2);
      const [failure] = JSON.parse(e.stdout).failures;
      assert.equal(failure.path, "session.tenantScope");
      return true;
    });
  },
);
test(
  "G10: two correct tenant totals from different previews cannot prove isolation",
  options,
  async (t) => {
    const { f, review, config, path } = await candidate(t);
    const second = await f.cli(f.editor.token, [
      "preview",
      "test",
      "dashboard.one",
      "another-review.json",
      "another-session.json",
    ]);
    assert.notEqual(second.draftId, review.draftId);
    config.sessions.primary.token = (
      await json(join(f.dir, "another-session.json"))
    ).token;
    await save(path, config);
    await save(f.local("acceptance.json"), {
      version: 1,
      cases: suite.filter((c) => c.kind === "isolation"),
    });
    await assert.rejects(f.cli(f.editor.token, ["test"]), (e) => {
      assert.equal(e.code, 2);
      const [failure] = JSON.parse(e.stdout).failures;
      assert.equal(failure.id, "isolation");
      assert.equal(failure.reason, "CONTEXT_MISMATCH");
      assert.equal(failure.path, "otherSession.draft");
      assert.equal(failure.requestId, undefined);
      return true;
    });
    assert.equal((await f.admin.listReleases()).length, 0);
  },
);
for (const [fault, id] of Object.entries({
  formula: "ratio",
  join: "isolation",
  comparison: "comparison",
  isolation: "isolation",
  columns: "columns",
}))
  test("G10: injected " + fault + " blocks publication", options, async (t) => {
    const { f, review } = await candidate(t, fault);
    await assert.rejects(
      f.cli(f.publisher.token, ["apply", "test", "review.json", review.sha256]),
      (e) => {
        assert.equal(e.code, 1);
        const report = JSON.parse(e.stdout);
        assert.ok(
          report.failures.some((c) => c.id === id && c.requestId),
          JSON.stringify(report),
        );
        assert.doesNotMatch(e.stdout, /alpha|beta|99999|199998|SELECT/);
        return true;
      },
    );
    assert.equal((await f.admin.listReleases()).length, 0);
  });
