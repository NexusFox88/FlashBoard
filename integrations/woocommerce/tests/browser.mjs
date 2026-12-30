import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { createViewerClient } from "@flash_board/client/viewer";

const origin = "http://localhost:8987";
const bi = "http://127.0.0.1:4170";
const screen = "/wp-admin/admin.php?page=flashboard-store";
const browser = await chromium.launch({
  args: ["--host-resolver-rules=MAP localhost 127.0.0.1"],
});
let stage = "start";
function viewer(address) {
  const url = new URL(address);
  assert.equal(url.origin, bi);
  const token = new URLSearchParams(url.hash.slice(1)).get("token");
  assert.ok(token);
  const id = url.pathname.split("/").pop();
  const client = createViewerClient({
    baseUrl: bi,
    token,
    fetch(url, options) {
      const headers = new Headers(options.headers);
      headers.set("origin", bi);
      return fetch(url, { ...options, headers });
    },
  });
  return {
    rows: async (chart, filters = []) =>
      (await client.queryChart(id, chart, filters)).rows,
    export: () => client.exportChart(id, "breakdown"),
  };
}
async function login(user, width) {
  stage = "sign in " + user;
  const page = await browser.newPage({ viewport: { width, height: 920 } });
  page.setDefaultTimeout(22000);
  await page.route("**/*", (route) =>
    [origin, bi].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  await page.goto(origin + "/wp-login.php", { waitUntil: "domcontentloaded" });
  await page.locator("#user_login").fill(user);
  await page.locator("#user_pass").fill(process.env.SHOP_PASSWORD);
  await page.locator("#wp-submit").click();
  await page.waitForFunction(() => !location.pathname.endsWith("wp-login.php"));
  assert.ok(
    (await page.context().cookies()).some((c) =>
      c.name.startsWith("wordpress_logged_in_"),
    ),
  );
  return page;
}
async function report(page, action, expected) {
  const reply = page.waitForResponse(
    (r) =>
      r.url().endsWith("/admin-ajax.php") &&
      r.request().postData()?.includes("flashboard_view"),
  );
  await action();
  const response = await reply;
  assert.equal(response.status(), 200);
  const { data } = await response.json();
  assert.deepEqual(Object.keys(data), ["url"]);
  const frame = page.frameLocator("#flashboard-view iframe");
  await frame
    .getByText("Reconcile by status", { exact: true })
    .first()
    .waitFor();
  await frame.getByText("completed", { exact: true }).first().waitFor();
  const v = viewer(data.url);
  const net = await v.rows("net");
  if (Number(net[0].total_retained) !== expected) {
    console.error(
      "Fixture amount mismatch",
      Number(net[0].total_retained),
      expected,
    );
  }
  assert.equal(Number(net[0].total_retained), expected);
  return v;
}
async function formPost(page, prefix, override) {
  return page.evaluate(
    async ([prefix, override]) => {
      const form = document.querySelector("#flashboard-options");
      const data = form ? new FormData(form) : new FormData();
      data.set("action", "flashboard_view");
      for (const [key, val] of Object.entries(override)) data.set(key, val);
      return (
        await fetch(prefix + "/wp-admin/admin-ajax.php", {
          method: "POST",
          body: data,
        })
      ).status;
    },
    [prefix, override],
  );
}
try {
  const north = await login("north", 1366);
  stage = "first store dashboard";
  const a = await report(
    north,
    () => north.goto(origin + screen, { waitUntil: "domcontentloaded" }),
    130.25,
  );
  assert.equal(Number((await a.rows("count"))[0].orders), 3);
  assert.equal((await a.rows("daily")).length, 3);
  const res = await a.rows("breakdown");
  const sum = (f) =>
    res.reduce((n, row) => n + Math.round(100 * Number(row[f])), 0);
  assert.equal(sum("total_gross"), 17535);
  assert.equal(sum("total_refunds"), 4510);
  assert.equal(sum("total_retained"), 13025);
  assert.equal(
    Number(
      (
        await a.rows("net", [
          { field: "order_status", op: "eq", value: "completed" },
        ])
      )[0].total_retained,
    ),
    100.15,
  );
  await assert.rejects(a.export, (e) => e.status === 403);
  stage = "membership, nonce and store boundaries";
  assert.equal(await formPost(north, "", { site_id: "2" }), 400);
  assert.equal(await formPost(north, "", { fb_nonce: "invalid" }), 403);
  assert.equal(await formPost(north, "", { currency: "JPY" }), 400);
  assert.equal(await formPost(north, "/south", {}), 403);
  const customer = await login("visitor", 390);
  assert.equal(await formPost(customer, "", {}), 403);
  stage = "switch currency";
  const eur = await report(
    north,
    () =>
      north.selectOption("#flashboard-options select[name=currency]", "EUR"),
    45,
  );
  await assert.rejects(
    () => a.rows("net"),
    (e) => e.status === 403,
  );
  await report(
    north,
    () =>
      north.selectOption("#flashboard-options select[name=currency]", "GBP"),
    101,
  );
  await assert.rejects(
    () => eur.rows("net"),
    (e) => e.status === 403,
  );
  await report(
    north,
    () =>
      north.selectOption("#flashboard-options select[name=currency]", "USD"),
    130.25,
  );
  stage = "switch window";
  const latest = await report(
    north,
    () => north.selectOption("#flashboard-options select[name=days]", "90"),
    220.25,
  );
  const south = await login("south", 390);
  stage = "second store dashboard";
  const b = await report(
    south,
    () =>
      south.goto(origin + "/south" + screen, { waitUntil: "domcontentloaded" }),
    9900,
  );
  assert.deepEqual(
    await south
      .locator("#flashboard-options select[name=currency] option")
      .allTextContents(),
    ["USD"],
  );
  assert.ok(
    await south
      .locator("#flashboard-view iframe")
      .evaluate((f) => f.getBoundingClientRect().right <= innerWidth + 1),
  );
  stage = "role change";
  execFileSync("./wp", ["user", "set-role", "north", "customer"], {
    stdio: "pipe",
  });
  await assert.rejects(
    () => latest.rows("net"),
    (e) => e.status === 403,
  );
  assert.equal(await formPost(north, "", {}), 403);
  assert.equal(Number((await b.rows("net"))[0].total_retained), 9900);
  console.log("WooCommerce multisite browser checks passed.");
} catch (e) {
  // Playwright diagnostics may include a signed URL. Only publish a safe failure category.
  console.error(
    "Failed at",
    stage,
    e.name,
    e.status ?? "",
    e.code ?? "",
    e.stack
      ?.split("\n")
      .find((s) => s.includes("browser.mjs:"))
      ?.match(/browser.mjs:\d+:\d+/)?.[0] ?? "",
  );
  process.exitCode = 1;
} finally {
  await browser.close();
}
