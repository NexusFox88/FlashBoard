import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";

const original = process.argv.includes("--live")
  ? "https://nexusfox88.github.io/FlashBoard/"
  : null;
const root = await mkdtemp(join(tmpdir(), "usage-install-"));
async function artifact(name) {
  if (!original) return readFile(resolve("apps/showcase/dist", name));
  const r = await fetch(original + name);
  assert.ok(r.ok, name);
  return Buffer.from(await r.arrayBuffer());
}
try {
  const doc = new JSDOM(await artifact("templates/ai-usage/index.html")).window
    .document;
  const [registry, example, cmd] = Array.from(
    doc.querySelectorAll(".install-snippet code"),
    (el) => el.textContent,
  );
  assert.equal(registry, "npm install @flash_board/ai-usage@0.1.1");
  const url = new URL(cmd.replace(/^npm install /, ""));
  assert.equal(url.origin, "https://nexusfox88.github.io");
  assert.match(url.pathname, /^\/FlashBoard\/r\/ai-usage-\d+\.\d+\.\d+\.tgz$/);
  const rel = url.pathname.slice("/FlashBoard/".length);
  const data = await artifact(rel);
  const sha = createHash("sha256").update(data).digest("hex");
  assert.equal(sha, (await artifact(rel + ".sha256")).toString().split(" ")[0]);
  await writeFile(join(root, "dashboard.tgz"), data);
  for (const f of [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "index.html",
  ])
    await copyFile("examples/starters/" + f, join(root, f));
  function npm(...args) {
    execFileSync("npm", args, {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        npm_config_audit: "false",
        npm_config_fund: "false",
      },
    });
  }
  npm("ci");
  npm("install", original ? url.href : "./dashboard.tgz");
  const pkg = JSON.parse(
    await readFile(
      join(root, "node_modules/@flash_board/ai-usage/package.json"),
      "utf8",
    ),
  );
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
  assert.deepEqual(Object.keys(pkg.peerDependencies), ["react"]);
  assert.equal(
    JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"))
      .packages["node_modules/@flash_board/ai-usage"].integrity,
    "sha512-" + createHash("sha512").update(data).digest("base64"),
  );
  await writeFile(join(root, "Usage.tsx"), example);
  await writeFile(
    join(root, "main.tsx"),
    `import React from "react";
 import {createRoot} from "react-dom/client";
 import {Usage} from "./Usage";
 import {AIUsageDashboard} from "@flash_board/ai-usage";
 const event={id:"r2",day:"2026-01-02",model:"small",input:1,output:1};
 const prices={small:{input:1,output:1}};
 createRoot(document.querySelector("main")!).render(<div style={{maxWidth:340}}>
 <Usage/><AIUsageDashboard dark requests={[event]} prices={prices}/>
 <AIUsageDashboard requests={[event,{...event,input:3}]} prices={prices}/></div>);`,
  );
  npm("run", "build");
  const { preview } = await import(
    join(root, "node_modules/vite/dist/node/index.js")
  );
  const app = await preview({
    root,
    preview: { host: "127.0.0.1", port: 0, open: false },
  });
  try {
    const browser = await chromium.launch();
    try {
      const origin = "http://127.0.0.1:" + app.httpServer.address().port;
      for (const width of [390, 1440]) {
        const errors = [];
        const page = await browser.newPage({
          viewport: { width, height: 920 },
        });
        page.setDefaultTimeout(5000);
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (r) => {
          if (new URL(r.url()).origin !== origin)
            errors.push("unexpected request");
        });
        await page.goto(origin);
        const report = page.locator(".fs-report").first();
        const value = await report.innerText();
        assert.match(value, /350,000 units/);
        assert.match(value, /1 distinct request/);
        assert.match(value, /\$1\b/);
        await report.getByRole("button", { name: "Swift" }).press("Enter");
        await report.locator("summary").press("Enter");
        assert.match(
          await report.getByRole("table", { name: "Daily spend" }).innerText(),
          /\$1/,
        );
        assert.match(
          await page.locator('[data-theme="dark"]').innerText(),
          /<\$0.01/,
        );
        assert.ok(
          await page
            .locator('[data-theme="dark"] .fs-trend span')
            .evaluate((el) => el.getBoundingClientRect().height >= 2),
        );
        assert.match(
          await page.getByRole("alert").innerText(),
          /Check request IDs/,
        );
        assert.ok(await report.evaluate((e) => e.scrollWidth <= e.clientWidth));
        assert.deepEqual(errors, []);
        await page.close();
        console.log("AI usage", pkg.version, sha, width, "passed");
      }
    } finally {
      await browser.close();
    }
  } finally {
    await app.close();
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
