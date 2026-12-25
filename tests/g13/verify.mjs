// Opt-in. Both production hosts use the existing sample login and the same
// read-only fixture. Credentials stay outside screenshots and timing reports.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { createServer as listener } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createClient } from "@flash_board/client";
import { createServer } from "../../apps/server/dist/index.js";
import { authorDashboard } from "../../examples/next-postgres/provision.mjs";

const root = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
await mkdir(output);
const connectionString = process.env.TEST_DATABASE_URL;
assert.ok(connectionString);
const secret = () => randomBytes(32).toString("hex");
const adminToken = secret();
const dataDir = await mkdtemp(join(tmpdir(), "viewer-"));
const db = new pg.Client({ connectionString });
const server = await createServer({
  dataDir,
  port: 0,
  adminToken,
  tokenSecret: secret(),
  connectionKey: randomBytes(32).toString("base64"),
});
const children = [];
const timing = {};
let browser;
async function start(arm, config) {
  const socket = listener().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = String(socket.address().port);
  socket.close();
  await once(socket, "close");
  const origin = "http://127.0.0.1:" + port;
  const child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port],
    {
      cwd: join(root, arm),
      env: {
        ...config,
        PATH: process.env.PATH,
        APP_ORIGIN: origin,
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: "ignore",
    },
  );
  children.push(child);
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("Next exited");
    if (
      await fetch(origin)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return origin;
    await delay(150);
  }
  throw Error("Next failed to start");
}

async function reads() {
  const { rows } =
    await db.query(`select coalesce(sum(calls),0)::int as n from pg_stat_statements
 where dbid=(select oid from pg_database where datname=current_database())
 and userid=(select oid from pg_roles where rolname=current_user)
 and lower(query) like '%orders%' and lower(query) like '%sum(%' and query not like '%pg_stat_statements%'`);
  return rows[0].n;
}

const clickKey = async (page, name) => {
  const btn = page.getByRole("button", { name, exact: true });
  await btn.focus();
  await page.keyboard.press("Enter");
};
async function verifyReuse(origin) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let n = 0;
  const initial = await reads();
  let lastGrant;
  page.on("response", async (r) => {
    if (
      r.url() === origin + "/api/viewer" &&
      r.request().postDataJSON().action === "custom" &&
      r.ok()
    )
      lastGrant = await r.json();
  });
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/analytics/query")) n++;
  });
  const total = page.locator("output");
  await page.goto(origin + "/compare");
  await expect(total).toHaveText("5400");
  await expect(page.locator(".fb-point")).toHaveCount(2);
  const counts = [];
  async function count(expected) {
    const totals = [n, (await reads()) - initial];
    assert.deepEqual(totals, [expected, expected]);
    counts.push(totals);
  }
  await count(1);
  for (const [name, selector] of [
    ["ECharts", "#echarts svg"],
    ["Recharts", ".recharts-bar-rectangle"],
    ["Table", ".fb-table tbody"],
  ]) {
    await clickKey(page, name);
    await expect(page.locator(selector).first()).toBeVisible();
    await count(1);
  }
  await clickKey(page, "US");
  await expect(total).toHaveText("3000");
  await count(2);
  const pending = Promise.withResolvers(),
    release = Promise.withResolvers(),
    delivered = Promise.withResolvers();
  await page.route(
    "**/analytics/query",
    async (route) => {
      const old = await route.fetch();
      pending.resolve();
      await release.promise;
      await route.fulfill({ response: old }).catch(() => {});
      delivered.resolve();
    },
    { times: 1 },
  );
  await clickKey(page, "All");
  await Promise.race([
    pending.promise,
    delay(10000).then(() => {
      throw Error("old request missing");
    }),
  ]);
  await expect(total).toHaveCount(0);
  await clickKey(page, "Beta");
  await expect(total).toHaveText("99700");
  release.resolve();
  await delivered.promise;
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
  await expect(total).toHaveText("99700");
  await clickKey(page, "US");
  await expect(total).toHaveText("99000");
  await count(5);
  await expect(page.locator("body")).not.toContainText("5400");
  await clickKey(page, "Logout");
  await expect(page.getByText("Signed out")).toBeVisible();
  await expect(total).toHaveCount(0);
  const rejected = await createClient({
    ...lastGrant,
    fetch: (url, init) =>
      fetch(url, { ...init, headers: { ...init.headers, Origin: origin } }),
  })
    .queryAnalytics(lastGrant.dashboardId, {
      viewId: lastGrant.viewId,
      metrics: ["revenue"],
    })
    .then(
      () => 0,
      (e) => e.status,
    );
  assert.equal(rejected, 403);
  await count(5);
  await page.close();
  return { counts, rejected };
}
async function measure(arm, origin, width, colorScheme, inspect) {
  const page = await browser.newPage({
    viewport: { width, height: width === 390 ? 844 : 900 },
    colorScheme,
  });
  try {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto(origin, { waitUntil: "commit" });
    const ms = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const end = performance.now() + 15000;
          function ready() {
            const point = document.querySelector(
              '.fb-point[role="button"][tabindex="0"]',
            );
            if (
              point?.getBoundingClientRect().width > 0 &&
              !document.querySelector("main > button:disabled")
            )
              return resolve(Math.ceil(performance.now()));
            if (performance.now() > end)
              return reject(Error("Missing first chart"));
            requestAnimationFrame(ready);
          }
          ready();
        }),
    );
    if (inspect) {
      await expect(page.locator(".fb-point")).toHaveCount(2);
      await expect(page.locator("#host")).toHaveCSS(
        "color",
        colorScheme === "light" ? "rgb(18, 52, 86)" : "rgb(229, 237, 255)",
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      await page.screenshot({
        path: join(output, [arm, width, colorScheme].join("-") + ".png"),
      });
      if (arm === "candidate") {
        await clickKey(page, "US");
        await expect(page.locator(".fb-point")).toHaveCount(1);
        await clickKey(page, "Show table");
        await expect(page.locator("tbody")).toContainText("3000");
        await clickKey(page, "Show chart");
        await expect(page.locator(".fb-point")).toHaveCount(1);
      }
    }
    return ms;
  } finally {
    await page.close();
  }
}
try {
  await db.connect();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const admin = createClient({ baseUrl, token: adminToken });
  const connection = await admin.createConnection({
    name: "Fixture",
    connectionString,
  });
  const { id, analytics } = await authorDashboard(admin, connection.id);
  // Chart filters require a dashboard control in addition to analytics scope.
  const board = await admin.getDashboard(id);
  await admin.updateDashboard(
    id,
    {
      title: board.title,
      charts: board.charts,
      permissions: board.permissions,
      filters: [{ field: "country", label: "Country", type: "text" }],
    },
    { expectedRevision: board.updatedAt },
  );
  const issuer = await admin.createServiceCredential({
    name: "G13 test host",
    connectionIds: [connection.id],
    scopes: ["embeds:write"],
    expiresIn: 3600,
  });
  const config = {
    BI_URL: baseUrl,
    DASHBOARD: id,
    GRANT: JSON.stringify(analytics),
    ISSUER: issuer.token,
  };
  const origins = {
    baseline: await start("baseline", config),
    candidate: await start("candidate", config),
  };
  browser = await chromium.launch();
  const reuse = await verifyReuse(origins.candidate);
  console.log("reuse", JSON.stringify(reuse));
  await writeFile(join(output, "reuse.json"), JSON.stringify(reuse));
  let pass = true;
  const runs = process.argv.includes("--smoke") ? 1 : 20;
  for (const width of [390, 1440]) {
    for (const scheme of ["light", "dark"]) {
      const key = width + "-" + scheme;
      const group = (timing[key] = { baseline: [], candidate: [] });
      for (let i = 0; i < runs; i++) {
        for (const arm of i % 2
          ? ["candidate", "baseline"]
          : ["baseline", "candidate"]) {
          group[arm].push(
            await measure(arm, origins[arm], width, scheme, i === 0),
          );
        }
      }
      const rank = (a) =>
        [...a].sort((a, b) => a - b)[Math.ceil(0.95 * runs) - 1];
      group.p95 = {
        baseline: rank(group.baseline),
        candidate: rank(group.candidate),
      };
      console.log(key, group.p95);
      pass &&= group.p95.candidate <= 1.1 * group.p95.baseline;
      await writeFile(
        join(output, "timings.json"),
        JSON.stringify({ runs, timing }, null, 2),
      );
    }
  }
  if (runs === 20) assert.ok(pass, "G13 p95 budget exceeded");
} finally {
  await browser?.close();
  for (const child of children) child.kill();
  await db.end();
  server.close();
  await rm(dataDir, { recursive: true, force: true });
}
