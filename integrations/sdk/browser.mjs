import { chromium } from "playwright";
import { build } from "esbuild";
import { DatabaseSync } from "node:sqlite";
import { createDashboard, createQueryDashboard } from "@flash_board/sdk";
import assert from "node:assert/strict";
import { model } from "@flash_board/sdk/example";

const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "jsx",
    contents: `
    import {createRoot} from "react-dom/client";
    import {Dashboard} from "@flash_board/sdk/react";
    import "@flash_board/sdk/styles.css";
    const root=createRoot(document.getElementById("report"));
    window.selectViewer=viewerKey=>root.render(<Dashboard endpoint="/data" viewerKey={viewerKey} />);
    window.showOrders=(chartId,viewerKey="staff")=>root.render(<Dashboard title="Orders" chartId={chartId} endpoint="/orders" viewerKey={viewerKey} />);
    import { useAnalytics,useLocalAnalytics,notifyViewerChange,analyticsViewerKey } from "@flash_board/sdk/headless";
    window.notify = notifyViewerChange;
    window.keyFor = analyticsViewerKey;
    function Headless({viewerKey,owner}) {
      const local=useLocalAnalytics([{name:"red"},{name:"blue"}],viewerKey,owner);
      const view=useAnalytics({endpoint:"/orders",viewerKey,refreshMs:0});
      return <div>
        <button onClick={()=>local.select("name","red")}>Local {local.rows.length}</button>
        <button onClick={view.refresh}>Reload</button>
        {view.error && <p role="alert">{view.error}</p>}
        {!view.drill && view.rows.map(r=><button key={r.region} onClick={()=>view.select("region",r.region)}>{r.region}</button>)}
        {view.charts[1] && <output>{view.charts[1].explanation.included}</output>}
        <button onClick={()=>view.records("byRegion")}>Show rows</button>
        {view.drill && <button onClick={view.back}>Back</button>}
        {view.drill && <span>Records {view.rows.length}</span>}
      </div>
    }
    window.custom=(viewerKey,owner)=>root.render(<Headless viewerKey={viewerKey} owner={owner}/>);
    window.selectViewer("one");
  `,
  },
  define: { "process.env.NODE_ENV": '"production"' },
  jsx: "automatic",
  bundle: true,
  write: false,
  outfile: "host.js",
});
const js = outputFiles.find((f) => f.path.endsWith(".js")).text;
assert.doesNotMatch(
  js,
  /support_daily|compileQuery|createDashboard|QUERY_TIMEOUT|DATABASE_URL/,
);
const css = outputFiles.find((f) => f.path.endsWith(".css")).text;
const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE support_daily(workspace TEXT,day TEXT,channel TEXT,received INT,assessed INT,automated INT);
 INSERT INTO support_daily VALUES ('one','2026-12-01','Discord',8,8,1),('one','2026-12-02','Slack',2,2,2),
 ('two','2026-12-02','Private',31,12,3);`);
let workspace = "one",
  requests = 0;
const report = createDashboard(
  { ...model, dialect: "sqlite", source: { ...model.source, schema: "main" } },
  {
    authorize: () => (workspace ? { workspace } : null),
    execute: async ({ text, values }) => db.prepare(text).all(...values),
  },
);
let mayRead = true,
  loads = 0;
const source = Array.from({ length: 52 }, (_, i) => ({
  id: i,
  team: "a",
  region: i === 0 ? "East" : "West",
  amount: 10,
  note: "not visible",
}));
const dashboard = createQueryDashboard(
  {
    scope: ["team"],
    key: ["id"],
    dimensions: [{ field: "region", type: "string", filterable: true }],
    metrics: { sales: (rows) => rows.reduce((s, r) => s + r.amount, 0) },
    charts: [
      {
        id: "byRegion",
        title: "By region",
        type: "bar",
        dimension: "region",
        metric: "sales",
        details: ["id", "region", "amount"],
      },
      {
        id: "total",
        title: "All sales",
        type: "metric",
        metric: "sales",
        explain: { formula: "Sum of order amounts" },
      },
    ],
  },
  {
    authorize: () => (mayRead ? { team: "a" } : null),
    load: async () => {
      loads++;
      return source;
    },
  },
);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  let hold;
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.url() === "http://localhost/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><main id="report"></main>',
      });
    const business = req.url() === "http://localhost/orders";
    if (!business && req.url() !== "http://localhost/data")
      return route.abort();
    requests++;
    const response = await (business ? dashboard : report).handle(
      new Request(req.url(), {
        method: req.method(),
        headers: req.headers(),
        body: req.postData(),
      }),
    );
    if (business && hold) await hold();
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: await response.text(),
    });
  });
  await page.goto("http://localhost/");
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  const percent = (amount) =>
    page.locator(".fb-metric").filter({ hasText: amount }).waitFor();
  await percent(/^30(\.0)?%$/);
  await page.getByRole("button", { name: /Slack/ }).press("Enter");
  await percent(/^100(\.0)?%$/);
  await page.getByRole("button", { name: "Remove channel filter" }).click();
  await percent(/^30(\.0)?%$/);
  await page.getByRole("button", { name: "Show table" }).first().click();
  await page.locator("table").first().waitFor();
  assert.equal(requests, 3);
  assert.doesNotMatch(await page.locator("body").innerText(), /Private/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  db.exec(`INSERT INTO support_daily VALUES
    ('long','2026-12-02','SIGN_IN',14,14,7),
    ('long','2026-12-02','UPDATE_ACCOUNT',4,4,2),
    ('long','2026-12-02','UPDATE_PASSWORD',7,6,3);`);
  workspace = "long";
  await page.evaluate(() => window.selectViewer("long"));
  await percent(/^50(\.0)?%$/);
  await page.getByRole("button", { name: /UPDATE_PASSWORD/ }).waitFor();
  for (const width of [320, 360, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const labels = await page
      .locator(".fb-plot")
      .first()
      .locator(":scope > text")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON()),
      );
    assert.equal(labels.length, 3);
    for (const [i, box] of labels.entries()) {
      assert(box.width > 0 && box.left >= 0 && box.right <= width);
      for (const prev of labels.slice(0, i))
        assert(
          prev.right <= box.left ||
            prev.bottom <= box.top ||
            box.bottom <= prev.top,
          "Overlapping category labels at " + width + "px",
        );
    }
  }
  for (let i = 1; i <= 204; i++)
    db.prepare(
      "INSERT INTO support_daily VALUES ('big','2026-12-02',?,1,1,?)",
    ).run("Channel " + String(i).padStart(3, "0"), i === 204 ? 1 : 0);
  workspace = "big";
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => window.selectViewer("big"));
  const search = page.getByRole("searchbox");
  await search.waitFor();
  const before = requests;
  await search.fill("XYZ");
  await page.getByText("No matches on this page.").waitFor();
  await search.fill("Channel 123");
  await page.getByRole("button", { name: /Channel 123/ }).waitFor();
  assert.equal(requests, before);
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.press("Enter");
  await page.getByText("Rows 201–204").waitFor();
  assert.equal(await search.inputValue(), "");
  assert.equal(await next.isDisabled(), true);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: /Channel 204/ }).press("Enter");
  await percent(/^100(\.0)?%$/);
  await page.getByRole("button", { name: "Remove channel filter" }).click();
  await next.waitFor();
  workspace = null;
  await next.click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".fb-metric,.fb-inline-row").count(), 0);
  workspace = "two";
  await page.evaluate(() => window.selectViewer("two"));
  await percent(/^25(\.0)?%$/);
  assert.equal(await page.locator("table").count(), 0);
  assert.equal(await page.getByRole("button", { name: /Slack/ }).count(), 0);
  workspace = null;
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".fb-metric").count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.showOrders("byRegion"));
  await page.getByRole("heading", { name: "By region" }).waitFor();
  assert.equal(
    await page.getByRole("heading", { name: "All sales" }).count(),
    0,
  );
  await page.evaluate(() => window.showOrders());
  await page.getByRole("heading", { name: "All sales" }).waitFor();
  await page.getByRole("button", { name: /West/ }).press("Enter");
  await page.getByText("510", { exact: true }).first().waitFor();
  const view = page.getByRole("button", { name: "View records for By region" });
  await view.click();
  await page.getByText("Rows 1–50").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 50);
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /not visible|East/,
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await next.press("Enter");
  await page.getByText("Rows 51–51").waitFor();
  await page.getByRole("button", { name: "Back to report" }).click();
  await page.getByText("510", { exact: true }).first().waitFor();
  const last = loads;
  const beforeDenial = requests;
  mayRead = false;
  await view.click();
  await page.getByRole("alert").waitFor();
  assert.equal(loads, last);
  assert.equal(await page.locator("tbody tr,.fb-metric").count(), 0);
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /East|West|510|Back to report/,
  );
  assert.equal(
    await page.getByRole("button", { name: /Remove .*filter/ }).count(),
    0,
  );
  assert.equal(requests, beforeDenial + 1);
  mayRead = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByText("520", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: /East/ }).waitFor();
  assert.equal(requests, beforeDenial + 2);
  assert.equal(loads, last + 1);
  assert.equal(await page.locator("tbody tr").count(), 0);
  console.log(
    "Scoped single chart, full report, filtered records, pagination and revoked drill verified.",
  );
  console.log(
    "React dashboard verified with keyboard, mobile width, viewer switch and revocation.",
  );

  await page.getByText("How it’s calculated").click();
  await page.getByText("Sum of order amounts").waitFor();
  await page.evaluate(() => window.custom("first"));
  await page.locator("output").filter({ hasText: "52" }).waitFor();
  const beforeLocal = requests;
  await page.getByText("Local 2").click();
  await page.getByText("Local 1").waitFor();
  assert.equal(requests, beforeLocal);
  await page.getByRole("button", { name: "West" }).click();
  await page.locator("output").filter({ hasText: "51" }).waitFor();
  await page.getByText("Show rows").click();
  await page.getByText("Records 50").waitFor();
  await page.getByText("Back").click();
  await page.locator("output").filter({ hasText: "51" }).waitFor();
  mayRead = false;
  await page.evaluate(() => window.custom("removed"));
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator("output").count(), 0);
  await page.getByText("Local 2").waitFor();
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /East|West|Sum of order amounts/,
  );
  assert.deepEqual(
    await page.evaluate(() => [
      window.keyFor(null),
      window.keyFor({ userId: "", workspaceId: "a", permissionVersion: 1 }),
      window.keyFor({ userId: 1, workspaceId: "2", permissionVersion: 0 }) !==
        window.keyFor({ userId: "1", workspaceId: "2", permissionVersion: 0 }),
    ]),
    ["", "", true],
  );
  mayRead = true;
  await page.evaluate(() => window.notify());
  await page.locator("output").filter({ hasText: "52" }).waitFor();
  await page.getByRole("button", { name: "West" }).click();
  await page.locator("output").filter({ hasText: "51" }).waitFor();
  const other = await page.context().newPage();
  await other.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: '<main id="report"></main>' }),
  );
  await other.goto("http://localhost/");
  await other.addScriptTag({ content: js });
  await other.evaluate(() => window.notify());
  await page.locator("output").filter({ hasText: "52" }).waitFor();
  await other.close();
  // Hold an already parsed success so network cancellation cannot save us.
  // A second request from the same viewer loses access before the first settles.
  for (const status of [401, 403]) {
    await page.evaluate(() => window.custom("same-viewer"));
    await page.getByText("Reload").click();
    await page.locator("output").filter({ hasText: "52" }).waitFor();
    await page.evaluate((status) => {
      const fetch = window.fetch;
      window.fetch = async (...args) => {
        window.fetch = async () => {
          window.fetch = fetch;
          return new Response(null, { status });
        };
        const response = await fetch(...args);
        const data = await response.json();
        if (!response.ok || !data.charts.length) throw Error("Missing report");
        response.json = () =>
          new Promise((resolve) => {
            window.releaseSuccess = () => resolve(data);
          });
        return response;
      };
    }, status);
    await page.getByText("Reload").click();
    await page.waitForFunction(() => !!window.releaseSuccess);
    await page.getByText("Reload").click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Access denied" })
      .waitFor();
    const painted = await page.evaluate(async () => {
      const leaked = [];
      const observer = new MutationObserver(() => {
        if (
          document.querySelector("output") ||
          /East|West/.test(document.body.innerText)
        )
          leaked.push(document.body.innerText);
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      window.releaseSuccess();
      delete window.releaseSuccess;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      observer.disconnect();
      return leaked;
    });
    assert.deepEqual(painted, []);
    assert.equal(await page.locator("output").count(), 0);
    assert.match(await page.getByRole("alert").innerText(), /Access denied/);
  }
  await page.getByText("Reload").click();
  await page.locator("output").filter({ hasText: "52" }).waitFor();
  let delayed, release;
  const received = new Promise((r) => {
    delayed = r;
  });
  hold = () =>
    new Promise((r) => {
      release = r;
      delayed();
    });
  await page.getByText("Reload").click();
  await received;
  hold = undefined;
  mayRead = false;
  await page.evaluate(() => window.custom("second", "first"));
  await page.getByText("Local 0").waitFor();
  await page.getByRole("alert").waitFor();
  release();
  await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
  assert.equal(await page.locator("output").count(), 0);
  assert.doesNotMatch(await page.locator("body").innerText(), /East|West/);
  console.log(
    "Headless remote and local hooks, explanation and membership change verified.",
  );
} finally {
  await browser.close();
  db.close();
}
