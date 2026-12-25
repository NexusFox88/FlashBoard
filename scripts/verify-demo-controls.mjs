// Installable controls demo. Keep session URLs inside the test process.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify, parseEnv } from "node:util";
import { chromium, expect } from "@playwright/test";
const run = promisify(execFile);
const cli = resolve(process.env.TEST_CLI_ENTRY || "packages/cli/dist/index.js");
const temporary = await mkdtemp(join(tmpdir(), "fb-controls-"));
const root = join(temporary, "demo");
let host, browser;
const results = [];
async function verify(page, base, api) {
  const calls = [];
  page.on("request", (request) => {
    const match = new URL(request.url()).pathname.match(
      /charts\/([^/]+)\/query$/,
    );
    if (match) calls.push(match[1]);
  });
  const source = page.locator("#current");
  const frame = page.frameLocator("#dashboard");
  const finance = page.waitForResponse(
    (r) => r.url() === base + "/api/view/finance",
  );
  await page.goto(base);
  const original = await (await finance).json();
  const query = async (session) => {
    const { pathname, hash } = new URL(session.url);
    const id = pathname.split("/").at(-1);
    const res = await fetch(
      api + "/api/dashboards/" + id + "/charts/orders/query",
      {
        method: "POST",
        headers: {
          Authorization:
            "Bearer " + new URLSearchParams(hash.slice(1)).get("token"),
          Origin: api,
          "Content-Type": "application/json",
        },
        body: '{"filters":[]}',
      },
    );
    const value = await res.json();
    if (res.ok)
      assert.deepEqual(
        value.rows.map((row) => Number(row.id)),
        [101, 102, 103, 104, 105, 106, 107],
      );
    return [res.status, value.error?.code ?? value.rowCount];
  };
  await expect(page.locator("#access")).toContainText("Finance", {
    timeout: 15000,
  });
  await expect(frame.locator(".fb-metric")).toContainText("350");
  await expect(
    frame.getByRole("heading", { name: /Order details/ }),
  ).toBeVisible();
  await expect(page.locator("#orders")).toHaveText("1");
  await expect(page.locator("#trend")).toHaveText("1");
  await expect(source).toHaveText("$170");
  await expect(page.locator("#previous")).toHaveText("$200");
  assert.deepEqual(await query(original), [200, 7]);
  await expect(frame.locator("body")).not.toContainText(/99,?999/);
  await expect(
    frame.getByText("Dashboard controls", { exact: true }),
  ).toBeVisible();
  await expect(frame.getByLabel("Market", { exact: true })).toBeHidden();
  const counts = {};
  let total = 1;
  async function apply(market, days, expected) {
    calls.length = 0;
    await page.selectOption("#market", market);
    await page.selectOption("#days", String(days));
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/trend/query"),
    );
    await page.locator("#filters button").click();
    const result = await (await response).json();
    const values = ["revenue", "revenue__previous"].map((field) =>
      result.rows.reduce((sum, row) => sum + Number(row[field] ?? 0), 0),
    );
    assert.deepEqual(values, expected);
    await expect(page.locator("#trend")).toHaveText(String(++total));
    await expect(page.locator("#fixed")).toHaveText("1");
    await expect(page.locator("#orders")).toHaveText("1");
    await expect(source).toHaveText("$" + expected[0]);
    await expect(page.locator("#previous")).toHaveText("$" + expected[1]);
    await expect(frame.locator(".fb-metric")).toContainText("350");
    assert.deepEqual(calls, ["trend"]);
    counts[market + "-" + days] = values;
  }
  await apply("US", 1, [120, 100]);
  await apply("US", 2, [200, 100]);
  await apply("EU", 2, [50, 100]);
  await apply("", 1, [170, 200]);
  calls.length = 0;
  await frame.getByText("Dashboard controls", { exact: true }).click();
  await frame.getByLabel("Market", { exact: true }).fill("US");
  await expect(source).toHaveText("$120");
  await expect(page.locator("#market")).toHaveValue("US");
  await expect(page.locator("#trend")).toHaveText(String(++total));
  await expect(page.locator("#previous")).toHaveText("$100");
  assert.deepEqual(calls, ["trend"]);
  calls.length = 0;
  // Hold the new grant to check the gap between roles as well as the final view.
  const pending = page.waitForRequest(base + "/api/view/visitor");
  const release = Promise.withResolvers();
  await page.route(
    "**/api/view/visitor",
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const visitor = page.waitForResponse(
    (r) => r.url() === base + "/api/view/visitor",
  );
  await page.selectOption("#role", "visitor");
  try {
    await pending;
    assert.equal(
      (await page.locator("#dashboard").getAttribute("src")) === null,
      true,
    );
    await expect(source).toHaveText("—");
    await expect(page.locator("#orders")).toHaveText("0");
    await expect(
      frame.getByRole("heading", { name: /Order details/ }),
    ).toHaveCount(0);
  } finally {
    release.resolve();
  }
  const limited = await (await visitor).json();
  await expect(page.locator("#access")).toContainText("403");
  await expect(frame.locator(".fb-metric")).toContainText("350");
  await expect(
    frame.getByRole("heading", { name: /Order details/ }),
  ).toHaveCount(0);
  await expect(
    frame.getByText("Dashboard controls", { exact: true }),
  ).toHaveCount(0);
  await expect(
    frame.getByRole("button", { name: /Download.*CSV/ }),
  ).toHaveCount(0);
  await expect(page.locator("#filters")).toBeHidden();
  await expect(source).toHaveText("$170");
  assert.deepEqual(await query(original), [403, "FORBIDDEN"]);
  assert.deepEqual(await query(limited), [403, "VIEWER_OPERATION_DENIED"]);
  assert.equal(Object.keys(limited.reference).length, 1);
  await expect(page.locator("#trend")).toHaveText("1");
  await expect(page.locator("#fixed")).toHaveText("1");
  await expect(page.locator("#orders")).toHaveText("0");
  assert.deepEqual(calls.sort(), ["fixed", "trend"]);
  await expect(frame.locator("body")).not.toContainText(/99,?999/);
  await expect(page.locator("body")).not.toContainText(/99,?999/);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.selectOption("#role", "finance");
  await expect(page.locator("#orders")).toHaveText("1");
  await expect(page.locator("#access")).toContainText("Finance");
  await expect(
    frame.getByRole("heading", { name: /Order details/ }),
  ).toBeVisible();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  results.push({
    width: page.viewportSize().width,
    amounts: counts,
    detailDenied: true,
    oldSessionDenied: true,
    trendQueriesPerChange: 1,
    fixedQueriesPerChange: 0,
  });
}
try {
  const started = await run(process.execPath, [cli, "demo-controls", root], {
    timeout: 240000,
  });
  const demo = JSON.parse(started.stdout);
  const cwd = join(root, "host");
  const { FLASHBOARD_URL: api } = parseEnv(
    await readFile(join(cwd, ".env"), "utf8"),
  );
  host = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
    cwd,
    env: { PATH: process.env.PATH },
    stdio: "ignore",
  });
  await expect
    .poll(
      async () =>
        fetch(demo.url + "/health")
          .then((r) => r.status)
          .catch(() => 0),
      { timeout: 10000 },
    )
    .toBe(200);
  assert.equal(
    (
      await fetch(demo.url + "/api/view/finance", {
        method: "POST",
        headers: { Origin: "https://outside.example" },
      })
    ).status,
    403,
  );
  browser = await chromium.launch({ headless: true });
  for (const width of [1340, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(12000);
    await verify(page, demo.url, api);
    await page.close();
  }
  console.log(JSON.stringify({ passed: true, results }));
} catch (error) {
  if (error.cmd)
    console.error(
      "Could not create demo. Check the matching native image and Docker Compose.",
    );
  else
    console.error(
      String(error.message)
        .split("\n")
        .slice(0, 6)
        .join("\n")
        .replaceAll(/https?:\/\/\S+/g, "[URL]"),
      String(error.stack)
        .split("\n")
        .filter((s) => s.includes("verify-demo-controls.mjs:"))
        .at(0),
    );
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (host?.exitCode === null) {
    const closed = once(host, "exit");
    host.kill();
    await closed;
  }
  try {
    await run("docker", ["compose", "down", "-v"], {
      cwd: join(root, "service"),
      timeout: 30000,
    });
  } catch {
    process.exitCode = 1;
    console.error("Check the isolated demo service cleanup.");
  }
  await rm(temporary, { recursive: true, force: true });
}
