// Exercise the real bundle, resolver, service credential, signed viewer and SQLite.
// Only Atlassian's REST transport and the parent window are simulated.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, chmodSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const root = resolve(process.argv[2]);
const local = createRequire(root + "/package.json");
const { chromium } = await import("playwright");
const { build } = local("esbuild");
const { setup, sync } = await import(pathToFileURL(root + "/operator.mjs"));
const env = {
  ...process.env,
  JIRA_SITE: "https://sample.atlassian.net",
  JSM_PUBLIC_SLA_ID: "13",
  JSM_DESK_ID: "5",
  JIRA_EMAIL: "agent",
  JIRA_API_TOKEN: "synthetic",
};
assert.match(env.FLASHBOARD_ORIGIN, /^http:\/\/127\.0\.0\.1:\d+$/);
const cloud = "a0000000-1111-4111-8222-000000000001";
const issues = Array.from({ length: 9 }, (_, i) => ({
  id: String(101 + i),
  fields: { project: { id: "21" } },
}));
const cycle = (breached) => ({ breached, stopTime: { epochMillis: 30 } });
const metrics = [
  { completedCycles: [cycle(false)] },
  { completedCycles: [cycle(true)] },
  {
    completedCycles: [cycle(false)],
    ongoingCycle: { paused: true, breached: false },
  },
  { ongoingCycle: { paused: false, breached: true } },
  { ongoingCycle: { paused: false, breached: false } },
  null,
  { completedCycles: [cycle(true)] },
  { completedCycles: [cycle(false)] },
  { completedCycles: [cycle(false)] },
];
const config = await sync(env, async (url, init) => {
  assert.equal(new URL(url).origin, env.JIRA_SITE);
  if (url.endsWith("tenant_info")) {
    assert.ok(!init.headers.Authorization);
    return Response.json({ cloudId: cloud });
  }
  assert.ok(init.headers.Authorization);
  if (url.endsWith("/servicedesk/5"))
    return Response.json({ id: "5", projectId: "21" });
  if (url.endsWith("/search/jql")) {
    const body = JSON.parse(init.body);
    assert.match(body.jql, /project = 21 /);
    return Response.json(
      body.nextPageToken
        ? { isLast: true, issues: issues.slice(5) }
        : { isLast: false, issues: issues.slice(0, 5), nextPageToken: "page2" },
    );
  }
  const index = Number(url.match(/request\/(\d+)\/sla/)[1]) - 101;
  const metric = metrics[index];
  if (url.includes("start=0"))
    return Response.json({
      start: 0,
      values: [{ id: "2", name: "Internal only" }],
      isLastPage: false,
    });
  return Response.json({
    start: 1,
    values: metric ? [{ ...metric, id: "13", name: "Time to resolution" }] : [],
    isLastPage: true,
  });
});
chmodSync(env.SNAPSHOT_PATH, 0o644);
const settings = await setup(env, config);
process.env.FLASHBOARD_ISSUER = settings.grant.token;
const server = await build({
  entryPoints: [root + "/src/index.js"],
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
  plugins: [
    {
      name: "fixture",
      setup(b) {
        b.onResolve({ filter: /^@forge\/api$/ }, () => ({
          path: "api",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents:
            "export default globalThis.jsmFixture; export const route=(segments,...values)=>String.raw({raw:segments},...values)",
        }));
        b.onLoad({ filter: /portal\.json$/ }, () => ({
          loader: "json",
          contents: JSON.stringify(settings.config),
        }));
      },
    },
  ],
});
let ids = [101, 102, 103, 104, 105, 106, 107, 110],
  deny = false;
const now = Date.now();
globalThis.jsmFixture = {
  asUser: () => ({
    requestJira: async (url) => {
      if (deny) return new Response(null, { status: 403 });
      const query = new URL(url, config.site).searchParams;
      assert.equal(query.get("serviceDeskId"), "5");
      const start = Number(query.get("start"));
      return Response.json({
        start,
        isLastPage: start + 3 >= ids.length,
        values: ids.slice(start, start + 3).map((id) => ({
          issueId: String(id),
          issueKey: "HELP-" + id,
          serviceDeskId: "5",
          summary: "PRIVATE",
          reporter: { emailAddress: "PRIVATE" },
          createdDate: {
            epochMillis: now - (id === 107 ? 46 : id % 6) * 86400000,
          },
        })),
      });
    },
  }),
  fetch: async (url, init) => {
    const r = await fetch(url, init);
    if (!r.ok) throw new Error("Unexpected HTTP " + r.status);
    return r;
  },
};
const module = { exports: {} };
new Function("module", "require", server.outputFiles[0].text)(module, local);
const { handler } = module.exports;
function invoke(call) {
  return handler(
    { call, context: { cloudId: cloud, accountId: "forged" } },
    {
      principal: { accountId: "viewer" },
      installContext: "ari:cloud:jira::site/" + cloud,
    },
  );
}
const first = await invoke({
  functionKey: "serviceReport",
  payload: { issue: "109", serviceDeskId: "4" },
});
assert.ok(!first.error, "Could not run portal resolver");
assert.doesNotMatch(
  JSON.stringify(first),
  /PRIVATE|Internal only|HELP-109|token|issueId/,
);
assert.deepEqual(
  first.rows.map((r) => r.outcome),
  [
    "met",
    "missed",
    "paused",
    "overdue",
    "running",
    "unmeasured",
    "missed",
    "unavailable",
  ],
);
console.log("Signed viewer returned only the visible IDs and public metric");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 740, height: 860 } });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (err) => console.error(err.message));
  let opened;
  await page.exposeFunction("bridgeCall", async (op, call) => {
    if (op === "invoke") return invoke(call);
    if (op === "navigate") opened = call;
  });
  await page.addInitScript(() => {
    globalThis.__bridge = { callBridge: globalThis.bridgeCall };
  });
  await page.goto(pathToFileURL(root + "/dist/index.html").href);
  const text = async (selector, expected) => {
    await page.waitForFunction(
      ([s, v]) => document.querySelector(s)?.textContent === v,
      [selector, expected],
    );
  };
  await text("#rate", "50%");
  await text("#active", "3");
  await text("#count", "7 of 7");
  if (env.SHOTS)
    await page.screenshot({ path: env.SHOTS + "/desktop.png", fullPage: true });
  await page.setViewportSize({ width: 360, height: 760 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.selectOption("#days", "90");
  await text("#rate", "33.3%");
  await page.selectOption("#filter", "missed");
  await text("#count", "2 of 8");
  if (env.SHOTS)
    await page.screenshot({ path: env.SHOTS + "/mobile.png", fullPage: true });
  await page.getByText("HELP-102", { exact: true }).click();
  assert.match(JSON.stringify(opened), /portal\/5\/HELP-102/);
  ids = [102, 109];
  const download = page.waitForEvent("download");
  await page.click("#export");
  const csv = readFileSync(await (await download).path(), "utf8");
  assert.match(csv, /HELP-102/);
  assert.doesNotMatch(csv, /107|109|PRIVATE/);
  await page.selectOption("#filter", "all");
  await text("#count", "2 of 2");
  ids = [109];
  await page.click("#refresh");
  await text("#count", "1 of 1");
  assert.doesNotMatch(await page.locator("body").textContent(), /HELP-102/);
  deny = true;
  await page.click("#refresh");
  await page.getByText("Report unavailable.", { exact: false }).waitFor();
  assert.ok(await page.locator("#report").isHidden());
  assert.doesNotMatch(await page.locator("body").textContent(), /HELP-/);
  deny = false;
  ids = [];
  await page.click("#refresh");
  await page.getByText("No visible requests", { exact: false }).waitFor();
  console.log(
    "Browser verified desktop, 360px, periods, drill-through, filtered CSV and revoked access",
  );
} finally {
  await browser.close();
}
