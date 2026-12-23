import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify, parseEnv } from "node:util";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { host } from "./host.mjs";

const run = promisify(execFile);
const image =
  "ghcr.io/nexusfox88/flashboard@sha256:8dbbe610b9aad6b7dfad42f08015da211d2470559b40aca9e78584ca2224fa59";
const watch = process.argv.includes("--watch");
const capture = process.argv.includes("--capture");
const clock = () => performance.now();
const elapsed = (t) => Math.round(clock() - t);
const fixtures = await readFile("orders.sql", "utf8");
const csvRows = (text) =>
  text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .map((s) => s.replaceAll('"', ""));
async function test(arm, stage, browser) {
  const revision = stage === "restore" ? "gross" : stage;
  const [gross, us, gb, beta] =
    revision === "net" ? [3700, 2300, 1400, 8500] : [4000, 2600, 1400, 9000];
  const record = { arm, stage, passed: [] };
  const root = await mkdtemp(join(tmpdir(), "build-embed-"));
  const service = join(root, "demo/service");
  let api,
    app,
    compose = false,
    step = "BOOT",
    start = clock();
  const check = async (id, fn) => {
    step = id;
    await fn();
    record.passed.push(id);
  };
  const contexts = [];
  try {
    const { create } = await import("./" + arm + "-" + revision + ".mjs");
    let dbPath = join(root, "bench.db"),
      options;
    if (arm === "flashboard") {
      const cli = fileURLToPath(
        new URL("node_modules/@flash_board/cli/dist/index.js", import.meta.url),
      );
      await run(process.execPath, [cli, "demo", "demo"], {
        cwd: root,
        timeout: 210000,
        env: { ...process.env, FLASHBOARD_DEMO_IMAGE: image },
      });
      compose = true;
      const env = parseEnv(
        await readFile(join(root, "demo/host/.env"), "utf8"),
      );
      options = {
        baseUrl: env.FLASHBOARD_URL,
        adminToken: env.FLASHBOARD_ADMIN_TOKEN,
      };
      dbPath = join(service, "reporting/bench.db");
    } else options = { dbPath };
    const db = new DatabaseSync(dbPath);
    try {
      db.exec(fixtures);
    } finally {
      db.close();
    }
    app = await host();
    record.setupMs = elapsed(start);
    step = "REGISTER";
    start = clock();
    api = await create({ ...options, origin: app.origin });
    app.bind(api);
    record.registerMs = elapsed(start);
    start = clock();
    const page = async () => {
      const context = await browser.newContext({
        viewport: { width: 1040, height: 650 },
        acceptDownloads: true,
      });
      contexts.push(context);
      const p = await context.newPage();
      p.setDefaultTimeout(9000);
      await p.goto(app.origin);
      return p;
    };
    const a = await page(),
      b = await page();
    const post = async (p, path, ticket) =>
      p.request.post(app.origin + path, {
        headers: {
          Origin: app.origin,
          ...(ticket ? { "X-Viewer": ticket } : {}),
        },
      });
    const frame = (p) => p.frameLocator("iframe");
    const amount = async (p, n) =>
      frame(p)
        .locator("output")
        .filter({
          hasText: new RegExp("^\\$" + n.toLocaleString("en-US") + "$"),
        })
        .waitFor();
    const click = async (p, text) =>
      p.getByRole("button", { name: text, exact: true }).click();
    const shot = async (p, name) => {
      if (watch) {
        await p.bringToFront();
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (capture)
        await p.screenshot({
          path: "captures/" + arm + "-" + stage + "-" + name + ".png",
        });
    };
    const login = async (p, name, total) => {
      const wait = p.waitForResponse((r) => r.url() === app.origin + "/ticket");
      await click(p, name);
      const response = await wait;
      assert.equal(response.status(), 200);
      const key = await response.text();
      await amount(p, total);
      return key;
    };
    let first, second, other;
    await check("ANONYMOUS", async () =>
      assert.equal((await post(a, "/ticket")).status(), 401),
    );
    await check("ACME", async () => {
      first = await login(a, "Alex", gross);
      await shot(a, "all");
      const r = await post(a, "/ticket");
      assert.equal(r.status(), 200);
      second = await r.text();
      assert.notEqual(first, second);
      const full = await post(a, "/data", second);
      assert.deepEqual(
        (await full.json()).map((x) => [x.country, Number(x.revenue)]).sort(),
        [
          ["GB", gb],
          ["US", us],
        ],
      );
    });
    const filter = async (p, code, value) => {
      await frame(p).locator("select").selectOption(code);
      await amount(p, value);
    };
    await check("US", async () => {
      await filter(a, "US", us);
      await shot(a, "us");
    });
    await check("CSV", async () => {
      const file = a.waitForEvent("download");
      await frame(a).getByRole("button", { name: "CSV" }).click();
      const download = await file;
      assert.deepEqual(csvRows(await readFile(await download.path(), "utf8")), [
        "country,revenue",
        "US," + us,
      ]);
      await download.delete();
    });
    await check("GB", () => filter(a, "GB", gb));
    await check("INVALID_FILTER", async () =>
      assert.equal((await post(a, "/data?country=XX", first)).status(), 403),
    );
    await check("INVALID_TICKET", async () =>
      assert.equal((await post(a, "/data", "unknown")).status(), 403),
    );
    await check("BETA", async () => {
      other = await login(b, "Bea", beta);
      await shot(b, "beta");
    });
    await check("EMPTY", async () => {
      await filter(b, "GB", 0);
      assert.deepEqual(
        csvRows(await (await post(b, "/export?country=GB", other)).text()),
        ["country,revenue"],
      );
    });
    await check("REVOKE", async () => {
      const wait = a.waitForResponse((r) => r.url() === app.origin + "/logout");
      await click(a, "Log out");
      assert.equal((await wait).status(), 200);
      for (const key of [first, second])
        for (const path of ["/data", "/export"])
          assert.equal((await post(a, path, key)).status(), 403);
    });
    await check("OTHER_LOGIN", async () => {
      const r = await post(b, "/data", other);
      assert.equal(r.status(), 200);
      assert.deepEqual(
        (await r.json()).map((x) => [x.country, Number(x.revenue)]),
        [["US", beta]],
      );
    });
    Object.assign(record, {
      checksMs: elapsed(start),
      acme: gross,
      us,
      gb,
      beta,
      revoked: 4,
    });
  } catch (err) {
    record.failed = step;
    if (/^[A-Z_]{2,60}$/.test(err.code)) record.code = err.code;
    process.exitCode = 1;
  } finally {
    for (const c of contexts) await c.close();
    await api?.close();
    app?.close();
    if (compose)
      await run("docker", ["compose", "down", "-v"], {
        cwd: service,
        timeout: 120000,
      });
    await rm(root, { recursive: true, force: true });
    console.log(JSON.stringify(record));
  }
}
if (capture) await mkdir("captures", { recursive: true });
const browser = await chromium.launch({ headless: !watch });
try {
  for (const stage of ["gross", "net", "restore"]) {
    if (process.argv.includes("--gross-only") && stage !== "gross") break;
    for (const arm of stage === "net"
      ? ["flashboard", "direct"]
      : ["direct", "flashboard"])
      await test(arm, stage, browser);
    if (process.exitCode) break;
  }
} finally {
  await browser.close();
}
