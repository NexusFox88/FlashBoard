// Exercise the packaged CLI against copies of the existing example apps.
// No development credential, workspace dependency or live customer data is used.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  realpath,
  mkdir,
  rename,
  readFile,
  writeFile,
  rm,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const kit = process.argv[2] || resolve("apps/showcase/dist/flashboard-add.tgz");
const work = await realpath(await mkdtemp(join(tmpdir(), "fb-portal-")));
const cli = join(work, "node_modules/@flash_board/cli/dist/index.js");
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
function run(cwd, exe, ...args) {
  return execFileSync(exe, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
    timeout: 240000,
  });
}
async function snapshot(root) {
  const files = {};
  async function read(folder) {
    for (const item of await readdir(join(root, folder), {
      withFileTypes: true,
    })) {
      if (
        [
          "node_modules",
          "dist",
          ".next",
          "next-env.d.ts",
          "tsconfig.tsbuildinfo",
        ].includes(item.name)
      )
        continue;
      const name = join(folder, item.name);
      if (item.isDirectory()) await read(name);
      else
        files[name] = createHash("sha256")
          .update(await readFile(join(root, name)))
          .digest("hex");
    }
  }
  await read("");
  return files;
}
async function exercise(browser, root, mode, vite) {
  const port = vite ? "3792" : "3791",
    base = "http://127.0.0.1:" + port;
  const cmd = (...args) =>
    JSON.parse(run(root, process.execPath, cli, ...args));
  const add = ["add", mode, "--demo", "--port", port];
  const cases = {
    "ai-usage": [42000, "Model", "Atlas", 28000, 90000],
    "customer-analytics": [54, "Feature", "Reports", 42, 100],
    revenue: [3500, "Plan", "Pro", 500, 7000],
    "tenant-dashboard": [2500, "Project", "Editor", 1250, 4000],
  };
  const frame = mode === "dashboard" || Object.hasOwn(cases, mode);
  const [first, label, value, filtered, second] = cases[mode] ?? [
    4000,
    "Country",
    "US",
    2600,
    9000,
  ];
  const before = await snapshot(root);
  const p = cmd(...add, "--dry-run");
  assert.deepEqual(cmd(...add, "--json"), p);
  if (Object.hasOwn(cases, mode)) {
    const { first: left, filter, second: right } = p.contract.example;
    assert.deepEqual(
      [left.total, filter.value, filter.total, right.total],
      [first, value, filtered, second],
    );
    assert.equal(p.contract.target, mode);
    assert.equal(p.contract.sessionFilter, "tenant_id");
  }
  assert.deepEqual(await snapshot(root), before);
  assert.equal(cmd(...p.confirm).action, "installed");
  let child, page;
  try {
    assert.deepEqual(cmd(...p.confirm).files, []);
    run(root, process.execPath, "--test", "flashboard/access.test.mjs");
    run(root, "npm", "run", "build");
    if (vite) run(root, process.execPath, "flashboard/build.mjs");
    run(root, "./node_modules/.bin/tsc", "--noEmit");
    child = spawn(process.execPath, [cli, "run-app"], {
      cwd: root,
      env,
      stdio: "inherit",
      detached: true,
    });
    await expect
      .poll(
        async () =>
          fetch(base)
            .then((r) => r.status)
            .catch(() => 0),
        { timeout: 30000 },
      )
      .toBe(200);
    page = await browser.newPage({
      viewport: { width: vite ? 390 : 1280, height: 840 },
    });
    await page.goto(base);
    await expect(page.locator("h1").first()).toHaveText(
      vite ? "Sales by market" : "Order revenue",
    );
    await page.goto(base + p.route);
    const call = () =>
      page.evaluate(
        async () =>
          (
            await fetch("/api/flashboard", {
              method: "POST",
              body: JSON.stringify({ tenantId: "beta" }),
            })
          ).status,
      );
    const click = (name) => page.getByRole("button", { name }).click();
    const amount = async (n) => {
      const text = n.toLocaleString("en-US");
      if (frame)
        await expect(
          page
            .frameLocator("iframe")
            .locator(".fb-metric")
            .filter({ hasText: text })
            .first(),
        ).toBeVisible({ timeout: 15000 });
      else if (mode === "chart")
        await expect(page.locator("strong")).toContainText(text);
      else await expect(page.locator("pre")).toContainText(String(n));
    };
    await expect(page.getByRole("status")).toContainText("Sign in");
    assert.equal(await call(), 401);
    await click(/Ada/);
    await amount(first);
    const old = await page.context().cookies();
    if (frame)
      await page
        .frameLocator("iframe")
        .getByLabel(label, { exact: true })
        .fill(value);
    else await click(/United States/);
    await amount(filtered);
    await click(/Ben/);
    await amount(second);
    await click(/Sign out/);
    await expect(page.getByRole("status")).toContainText("Sign in");
    assert.equal(await call(), 401);
    await page.context().addCookies(old);
    assert.equal(await call(), 401);
    await expect(page.locator("iframe, strong, pre")).toHaveCount(0);
  } finally {
    await page?.close();
    if (child?.pid && child.exitCode === null) {
      process.kill(-child.pid, "SIGTERM");
      await pause(300);
    }
    const u = cmd("undo");
    assert.deepEqual(u.conflicts, []);
    const result = cmd(...u.confirm);
    assert.deepEqual(result.pending, []);
    assert.deepEqual(result.conflicts, []);
  }
  assert.deepEqual(await snapshot(root), before);
  console.log(p.directory, mode, "verified");
}
const browser = await chromium.launch();
try {
  run(
    work,
    "npm",
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--prefix",
    work,
    kit,
  );
  for (const vite of [false, true]) {
    const root = join(work, vite ? "vite" : "next");
    await mkdir(root);
    const archive = join(work, "app.tar");
    run(
      process.cwd(),
      "git",
      "archive",
      "-o",
      archive,
      "HEAD:examples/" + (vite ? "supabase" : "next-postgres"),
    );
    run(root, "tar", "xf", archive);
    if (vite) {
      // Extract the Vite-only preview from the hybrid Next + Vite starter.
      await rename(join(root, "app/style.css"), join(root, "style.css"));
      await rm(join(root, "app"), { recursive: true });
      const file = join(root, "preview.jsx");
      await writeFile(
        file,
        (await readFile(file, "utf8")).replace(
          "./app/style.css",
          "./style.css",
        ),
      );
      for (const name of ["package.json", "package-lock.json"]) {
        const path = join(root, name);
        const pkg = JSON.parse(await readFile(path, "utf8"));
        const app = pkg.packages?.[""] ?? pkg;
        delete app.dependencies.next;
        app.scripts = { build: "vite build" };
        await writeFile(path, JSON.stringify(pkg));
      }
      await writeFile(
        join(root, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            allowJs: true,
            noEmit: true,
            jsx: "react-jsx",
            skipLibCheck: true,
            moduleResolution: "bundler",
            module: "ESNext",
            target: "ES2022",
          },
          include: ["**/*.jsx", "**/*.tsx"],
        }),
      );
    }
    run(root, "npm", "ci", "--no-audit", "--no-fund");
    for (const source of vite ? [false] : [false, true]) {
      if (source) {
        await mkdir(join(root, "src"));
        await rename(join(root, "app"), join(root, "src/app"));
      }
      for (const mode of vite
        ? [
            "chart",
            "dashboard",
            "ai-usage",
            "customer-analytics",
            "revenue",
            "tenant-dashboard",
          ]
        : ["chart", "dashboard", "analytics-api"]) {
        await rm(join(root, ".next"), { recursive: true, force: true });
        await exercise(browser, root, mode, vite);
      }
    }
    await rm(root, { recursive: true });
  }
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true });
}
