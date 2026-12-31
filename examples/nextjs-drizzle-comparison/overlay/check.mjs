import { readFileSync, writeFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const { chromium } = await import("playwright");
assert.match(process.env.PGHOST ?? "", /^\/tmp\/fb-pg\.[A-Za-z0-9]{6}$/);
assert.equal(process.env.PGUSER, "local_only");
const pw = process.env.FIXTURE_PASS;
assert.ok(pw);
const url = "http://localhost:36971";
const engines = ["flashboard", "cube"];
const pg = (sql) =>
  execFileSync(
    "psql",
    ["-XqAt", "-v", "ON_ERROR_STOP=1", "-d", "activity_comparison", "-c", sql],
    { encoding: "utf8" },
  ).trim();
assert.equal(pg("select current_database()"), "activity_comparison");
assert.equal(pg("show data_directory"), process.env.CLUSTER_PATH);
const browser = await chromium.launch({ headless: true });
const result = { tests: [], postgres: pg("show server_version"), latency: [] };
const log = (...x) => {
  result.tests.push(x);
  console.log(...x);
};
const post = async (page, k, body = {}) => {
  const start = performance.now();
  const r = await page.request.post(url + "/api/" + k, {
    headers: { Origin: url },
    data: body,
    maxRedirects: 0,
    timeout: 60000,
  });
  const data = await r.text();
  if (r.status() >= 500)
    throw Error(k + " " + r.status() + " " + data.slice(0, 240));
  return {
    status: r.status(),
    ms: performance.now() - start,
    data: JSON.parse(data),
  };
};
const filter = (action) => ({
  filters: [{ field: "action", op: "eq", value: action }],
});
function canonical(k, d) {
  if (k === "cube")
    return [
      +d.summary[0]["Activity.total"],
      +d.summary[0]["Activity.categories"],
      Object.fromEntries(
        d.breakdown.map((r) => [r["Activity.action"], +r["Activity.total"]]),
      ),
    ];
  return [
    +d.charts[0].data.rows[0].total,
    +d.charts[1].data.rows[0].categories,
    Object.fromEntries(d.charts[2].data.rows.map((r) => [r.action, +r.total])),
  ];
}
async function login(p, acct) {
  p.setDefaultTimeout(25000);
  await p.goto(url + "/sign-in", { timeout: 90000 });
  await p.locator("input[name=email]").fill(acct + "@example.test");
  await p.locator("input[name=password]").fill(pw);
  await p.locator("button[type=submit]").first().click();
  await p.waitForURL(/\/dashboard/, { timeout: 45000 });
}
function reset() {
  pg(
    "DELETE FROM team_members WHERE user_id=1; INSERT INTO team_members(team_id,user_id,role) VALUES (1,1,'owner'); DELETE FROM activity_logs WHERE id>27;",
  );
}
const check = async (p, title, body, expect) => {
  for (const k of engines) {
    const r = await post(p, k, body);
    if (typeof expect === "number") {
      assert.equal(r.status, expect, JSON.stringify(r).slice(0, 180));
      log(title, k, r.status);
    } else {
      assert.equal(r.status, 200, JSON.stringify(r));
      const row = canonical(k, r.data);
      assert.deepEqual(row, expect);
      log(title, k, ...row);
    }
  }
};
const snapshot = async (p, name) => {
  await p.screenshot({ path: name + ".png", fullPage: true });
  const widths = await p.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  assert(widths[0] <= widths[1] + 1, JSON.stringify(widths));
  log(name, widths);
};
async function visible(p, n) {
  for (const engine of engines) {
    const box = p.locator('[data-engine="' + engine + '"]');
    if (n === 403) {
      await box.getByText("Denied 403", { exact: true }).waitFor();
      assert.equal(await box.locator("strong").count(), 0);
    } else
      await box
        .locator("strong")
        .getByText(String(n), { exact: true })
        .waitFor();
  }
}
const expected = [
  25,
  3,
  { SIGN_IN: 14, UPDATE_ACCOUNT: 4, UPDATE_PASSWORD: 7 },
];
try {
  reset();
  const p = await browser.newPage({ viewport: { width: 1330, height: 845 } });
  await check(p, "anonymous", {}, 403);
  await login(p, "a");
  const baseline = pg(
    "SELECT count(*) FILTER (WHERE team_id=1),count(*) FILTER (WHERE user_id=1),count(*) FILTER (WHERE team_id=1 AND user_id=1),count(*) FILTER (WHERE team_id=1 AND user_id=1 AND action='SIGN_IN') FROM activity_logs",
  );
  assert.equal(baseline, "26|26|25|14");
  log("direct SQL", baseline);
  await check(p, "Alice", {}, expected);
  await check(p, "sign in", filter("SIGN_IN"), [14, 1, { SIGN_IN: 14 }]);
  await check(p, "empty", filter("NO_SUCH_ACTION"), [0, 0, {}]);
  for (const field of ["user_id", "team_id"])
    await check(
      p,
      "reject " + field,
      { filters: [{ field, op: "eq", value: "2" }] },
      400,
    );
  await p.goto(url + "/dashboard/compare");
  await visible(p, 25);
  await snapshot(p, "desktop");
  await p.getByText("Sign-ins", { exact: true }).click();
  await visible(p, 14);
  await p.setViewportSize({ width: 390, height: 844 });
  await snapshot(p, "mobile");
  await p.getByText("All events", { exact: true }).click();
  await visible(p, 25);
  const b = await browser.newPage();
  await login(b, "b");
  await check(b, "Bob", {}, [2, 2, { B_ONLY: 1, SIGN_IN: 1 }]);
  await check(p, "Alice after Bob", {}, expected);
  // Warm the two shapes then alternate AB/BA with one outstanding request.
  for (let i = -4; i < 40; i++) {
    const filtered = Math.abs(i) % 4 >= 2;
    for (const k of i % 2 === 0 ? engines : [...engines].reverse()) {
      const pos = statSync("pg.log").size;
      const r = await post(p, k, filtered ? filter("SIGN_IN") : {});
      assert.equal(r.status, 200);
      assert.deepEqual(
        canonical(k, r.data),
        filtered ? [14, 1, { SIGN_IN: 14 }] : expected,
      );
      const statements = readFileSync("pg.log")
        .subarray(pos)
        .toString()
        .split("\n")
        .filter((l) => /LOG:\s+(?:execute|statement:)/.test(l));
      if (i >= 0)
        result.latency.push({
          engine: k,
          round: i,
          filtered,
          ms: r.ms,
          statements: statements.length,
          reports: statements.filter((l) => /activity_logs/.test(l)).length,
        });
    }
  }

  pg("DELETE FROM team_members WHERE user_id=1");
  await check(p, "removed", {}, 403);
  await p.getByText("Refresh", { exact: true }).click();
  await visible(p, 403);
  await snapshot(p, "removed");
  await check(b, "Bob after removal", {}, [2, 2, { B_ONLY: 1, SIGN_IN: 1 }]);
  pg("INSERT INTO team_members(team_id,user_id,role) VALUES(2,1,'member')");
  await check(p, "moved", {}, [1, 1, { HIDDEN_OTHER: 1 }]);
  await p.getByText("Refresh", { exact: true }).click();
  await visible(p, 1);
  pg(
    "DELETE FROM team_members WHERE user_id=1; INSERT INTO team_members(team_id,user_id,role) VALUES(1,1,'owner')",
  );
  await check(p, "restored", {}, expected);
  await p.goto(url + "/dashboard/analytics");
  const panel = p.locator(".fb-inline");
  await panel.locator(".fb-metric").first().waitFor();
  const bar = panel.locator("svg [role=button]").first();
  await bar.focus();
  await p.keyboard.press("Enter");
  await panel.getByRole("button", { name: /Remove .* filter/ }).waitFor();
  await panel
    .locator(".fb-metric")
    .first()
    .getByText("14", { exact: true })
    .waitFor({ timeout: 5000 });
  log("native FlashBoard keyboard", (await panel.innerText()).slice(0, 110));
  for (const count of [201]) {
    pg(
      "INSERT INTO activity_logs(team_id,user_id,action) SELECT 1,1,'CAT_'||n FROM generate_series(1," +
        count +
        ") n",
    );
    for (const k of engines) {
      const r = await post(p, k);
      const [total, n, rows] = canonical(k, r.data);
      assert.equal(total, 25 + count);
      assert.equal(n, 3 + count);
      assert.equal(Object.keys(rows).length, 204);
      assert.equal(
        Object.values(rows).reduce((a, b) => a + b, 0),
        226,
      );
      log(
        "high cardinality",
        k,
        total,
        n,
        Object.keys(rows).length,
        r.data.charts?.[2].data.truncated ?? "n/a",
      );
    }
    await panel.getByRole("button", { name: "Remove action filter" }).click();
    await panel.getByRole("searchbox").fill("CAT_201");
    await panel.getByRole("button", { name: /CAT_201/ }).press("Enter");
    await panel
      .locator(".fb-metric")
      .first()
      .getByText("1", { exact: true })
      .waitFor();
    pg("DELETE FROM activity_logs WHERE action LIKE 'CAT_%'");
  }
  pg(
    "INSERT INTO activity_logs(team_id,user_id,action) SELECT 1,1,CASE WHEN n%2=0 THEN 'UPDATE_ACCOUNT' ELSE 'SIGN_IN' END FROM generate_series(1,100000) n; ANALYZE activity_logs;",
  );
  log(
    "big raw SQL",
    pg(
      "SELECT count(*),count(distinct action),count(*) filter(where action='SIGN_IN') FROM activity_logs WHERE team_id=1 AND user_id=1",
    ),
  );
  const all = [
    100025,
    3,
    { SIGN_IN: 50014, UPDATE_ACCOUNT: 50004, UPDATE_PASSWORD: 7 },
  ];
  const part = [50014, 1, { SIGN_IN: 50014 }];
  await check(p, "big", {}, all);
  for (let i = -8; i < 64; i++) {
    const filtered = Math.abs(i) % 4 >= 2;
    for (const k of i % 2 === 0 ? engines : [...engines].reverse()) {
      const pos = statSync("pg.log").size;
      const r = await post(p, k, filtered ? filter("SIGN_IN") : {});
      assert.equal(r.status, 200);
      assert.deepEqual(canonical(k, r.data), filtered ? part : all);
      const statements = readFileSync("pg.log")
        .subarray(pos)
        .toString()
        .split("\n")
        .filter((l) => /LOG:\s+(?:execute|statement:)/.test(l));
      if (i >= 0)
        result.latency.push({
          big: true,
          engine: k,
          round: i,
          filtered,
          ms: r.ms,
          statements: statements.length,
          reports: statements.filter((l) => /activity_logs/.test(l)).length,
        });
    }
  }
  assert.equal(result.latency.length, 208);
  for (const observation of result.latency)
    assert.equal(observation.reports, 2, JSON.stringify(observation));
  result.ok = true;
} finally {
  writeFileSync("proof.json", JSON.stringify(result, null, 2));
  await browser.close();
  reset();
}
