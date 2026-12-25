import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { server } from "./server.mjs";

const {
  HOST_ORIGIN: origin,
  FLASHBOARD_URL: base,
  FLASHBOARD_DASHBOARD_ID: id,
} = parseEnv(await readFile(".demo/host/.env", "utf8"));
async function orders(token, tenant) {
  const response = await fetch(
    base + "/api/dashboards/" + id + "/charts/orders/query",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        Authorization: "Bearer " + token,
      },
      body: '{"filters":[]}',
    },
  );
  if (tenant) {
    assert.equal(response.status, 200);
    const { rows } = await response.json();
    assert.equal(rows.length, tenant === "acme" ? 4 : 1);
    assert.ok(rows.every((row) => row.tenant_id === tenant));
    if (tenant === "beta")
      assert.deepEqual(
        rows.map((r) => Number(r.id)),
        [5],
      );
  }
  return response.status;
}
async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(10000);
  const frame = page.frameLocator("iframe");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const post = async (path, data) =>
    page.request.post(origin + "/session/" + path, {
      headers: { Origin: origin },
      data,
    });
  // Count dashboard API calls separately from host login and CORS preflights.
  const requests = [];
  const api = base + "/api/dashboards/" + id;
  const chartSession = () =>
    page.waitForResponse(
      (r) =>
        r.url() === origin + "/session/chart" &&
        r.request().method() === "POST",
    );
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().startsWith(api + "/"))
      requests.push(r.url().slice(api.length).split("?")[0]);
  });
  await page.goto(origin);
  assert.equal((await post("chart")).status(), 401);
  assert.equal((await post("login", "user=alex&password=wrong")).status(), 401);
  async function login(user, password, total) {
    await page.getByLabel("Username").fill(user);
    await page.getByLabel("Password").fill(password);
    await button("Sign in").click();
    await frame
      .locator(".fb-metric")
      .getByText(total, { exact: true })
      .waitFor();
    await frame.getByRole("table").waitFor();
  }
  await login("alex", "sample-a", "4,000");
  assert.doesNotMatch(await frame.getByRole("table").innerText(), /beta/i);
  const dashboard = [...requests].sort();
  assert.deepEqual(dashboard, [
    "/charts/countries/query",
    "/charts/monthly/query",
    "/charts/orders/query",
    "/charts/total/query",
    "/read",
  ]);
  await frame.getByLabel("Country", { exact: true }).fill("US");
  await frame
    .locator(".fb-metric")
    .getByText("2,600", { exact: true })
    .waitFor();
  await frame.getByText("2 rows returned", { exact: true }).last().waitFor();
  await frame
    .getByRole("cell", { name: "GB", exact: true })
    .first()
    .waitFor({ state: "detached" });
  const file = page.waitForEvent("download");
  await frame
    .getByRole("button", { name: "Download CSV for Orders", exact: true })
    .click();
  const csv = await readFile(await (await file).path(), "utf8");
  const lines = csv.trim().replaceAll('"', "").split(/\r?\n/);
  assert.deepEqual(lines, [
    "id,tenant_id,country,revenue",
    "1,acme,US,1200",
    "3,acme,US,1400",
  ]);
  const csvIds = lines.slice(1).map((row) => Number(row.split(",")[0]));
  const token = async () =>
    (await (await post("chart", { tenant_id: "beta", rowFilters: [] })).json())
      .token;
  const extra = await token();
  await orders(extra, "acme");
  requests.length = 0;
  const firstSession = chartSession();
  const countries = () =>
    page.waitForResponse(
      (r) =>
        r.url() === api + "/charts/countries/query" &&
        r.request().method() === "POST",
    );
  const chart = countries();
  await button("React chart").click();
  assert.deepEqual(
    (await (await chart).json()).rows
      .map((r) => [r.country, Number(r.revenue)])
      .sort(),
    [
      ["GB", 1400],
      ["US", 2600],
    ],
  );
  await page.getByText("2 rows returned", { exact: true }).waitFor();
  assert.equal(await page.locator("iframe").count(), 0);
  assert.equal(await page.locator("article").count(), 1);
  const before = (await (await firstSession).json()).token;
  const fullStatus = await orders(before, "acme");
  const mount = requests.splice(0);
  assert.deepEqual(mount, ["/read", "/charts/countries/query"]);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const filtered = countries();
  await page.getByLabel("Country", { exact: true }).fill("US");
  await page.getByText("1 row returned", { exact: true }).waitFor();
  const { rows: us } = await (await filtered).json();
  assert.deepEqual(
    us.map((r) => [r.country, Number(r.revenue)]),
    [["US", 2600]],
  );
  const filter = requests.splice(0);
  assert.deepEqual(filter, ["/charts/countries/query"]);
  const nextSession = chartSession();
  await button("Restrict to summary").click();
  await page.getByText("2 rows returned", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: /Download CSV/ }).count(),
    0,
  );
  const restricted = (await (await nextSession).json()).token;
  const summaryStatus = await orders(restricted);
  const revokedStatus = await orders(before);
  const otherStatus = await orders(extra);
  assert.equal(summaryStatus, 403);
  for (const status of [revokedStatus, otherStatus])
    assert.ok([401, 403].includes(status));
  await button("Dashboard iframe").click();
  await frame
    .locator(".fb-metric")
    .getByText("4,000", { exact: true })
    .waitFor();
  assert.equal(await frame.getByRole("table").count(), 0);
  assert.equal(await frame.getByLabel("Country", { exact: true }).count(), 0);
  assert.equal(
    await frame.getByRole("button", { name: /Download CSV/ }).count(),
    0,
  );
  await button("Sign out").click();
  await page.getByLabel("Username").waitFor();
  assert.equal((await post("chart")).status(), 401);
  await login("bea", "sample-b", "9,000");
  const rows = await frame.getByRole("table").innerText();
  assert.match(rows, /beta/);
  assert.doesNotMatch(rows, /acme/i);
  const beta = await token();
  await orders(beta, "beta");
  await button("Sign out").click();
  await page.getByLabel("Username").waitFor();
  const signedOutStatus = await orders(beta);
  assert.ok([401, 403].includes(signedOutStatus));
  await page.close();
  // Only emit checked fixture values and relative routes. No headers or session URLs.
  console.log(
    JSON.stringify({
      width,
      dashboard,
      csvIds,
      mount,
      filter,
      orders: {
        fullStatus,
        revokedStatus,
        otherStatus,
        summaryStatus,
        signedOutStatus,
      },
    }),
  );
}
let browser;
try {
  const db = new DatabaseSync(".demo/service/reporting/orders.db", {
    readOnly: true,
  });
  const sums = db
    .prepare(
      "SELECT tenant_id, SUM(revenue) AS revenue FROM orders GROUP BY tenant_id ORDER BY tenant_id",
    )
    .all();
  db.close();
  assert.deepEqual(
    sums.map((r) => [r.tenant_id, r.revenue]),
    [
      ["acme", 4000],
      ["beta", 9000],
    ],
  );
  browser = await chromium.launch();
  for (const width of [1440, 390]) await check(browser, width);
} finally {
  await browser?.close();
  server.close();
}
