import { chromium } from "playwright";
import { build } from "esbuild";
import { DatabaseSync } from "node:sqlite";
import { createDashboard } from "@flash_board/sdk";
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
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: "en-US" });
  page.setDefaultTimeout(6000);
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.url() === "http://localhost/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><main id="report"></main>',
      });
    if (req.url() !== "http://localhost/data") return route.abort();
    requests++;
    const response = await report.handle(
      new Request(req.url(), {
        method: req.method(),
        headers: req.headers(),
        body: req.postData(),
      }),
    );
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
  workspace = "two";
  await page.evaluate(() => window.selectViewer("two"));
  await percent(/^25(\.0)?%$/);
  assert.equal(await page.locator("table").count(), 0);
  assert.equal(await page.getByRole("button", { name: /Slack/ }).count(), 0);
  workspace = null;
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".fb-metric").count(), 0);
  console.log(
    "React dashboard verified with keyboard, mobile width, viewer switch and revocation.",
  );
} finally {
  await browser.close();
  db.close();
}
