import { createServer } from "node:http";
import { createClient } from "@flash_board/client";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  lstat,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { service, run, cli } from "./fixture.mjs";
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";

const codex = process.argv.includes("--codex"),
  watch = process.argv.includes("--watch");
const root = await mkdtemp(join(tmpdir(), "reviewed-metrics-"));
const { start, dispose } = service(root);
let browser,
  server,
  step = "setup";
const log = (name, value) => {
  step = name;
  console.log(JSON.stringify({ step, ...value }));
};
async function exercise() {
  const {
    admin,
    boards,
    editor,
    publisher,
    baseUrl,
    host,
    policy,
    validation,
  } = await start();
  let cwd = join(root, "review");
  const command = async (credential, args, expected) => {
    step = args[0];
    let out;
    try {
      out = await run(process.execPath, [fileURLToPath(cli), ...args], {
        cwd,
        timeout: 45000,
        env: {
          PATH: process.env.PATH,
          ...(credential
            ? {
                FLASHBOARD_URL: baseUrl,
                FLASHBOARD_TOKEN: credential.token,
                FLASHBOARD_PROJECT_VALIDATION: JSON.stringify(validation),
              }
            : {}),
        },
      });
    } catch (e) {
      let code;
      try {
        code = JSON.parse(e.stderr).error.code;
      } catch {}
      if (!expected || code !== expected)
        throw Error("CLI " + args[0] + " failed (" + (code || "unknown") + ")");
      log("rejected", { operation: args[0], code });
      return;
    }
    assert(!expected, "Expected rejection " + expected);
    return JSON.parse(out.stdout);
  };
  const git = (...args) => run("git", args, { cwd });
  const metric = "analytics/semanticView.orders.json";
  const path = () => join(cwd, metric);
  const pull = async () => {
    await mkdir(cwd);
    assert.equal((await command(editor, ["pull", "test"])).assets, 4);
    await git("init", "-q");
    await git("add", "--", metric);
  };
  await pull();
  const original = await readFile(path(), "utf8");
  const changed = original.replace('"field": "gross"', '"field": "net"');
  assert.notEqual(changed, original);
  log("baseline", { assets: 4 });
  const deps = ["dashboard.customer", "dashboard.executive"];
  if (codex) {
    // Only the synthetic definitions go to the coding agent. Keep the service
    // directory, environment map and both credentials outside its workspace.
    step = "Codex edit";
    const author = await mkdtemp(join(tmpdir(), "metric-author-"));
    try {
      const files = [
        "semanticView.orders.json",
        "dataset.sales.sql",
        "dashboard.executive.json",
        "dashboard.customer.json",
      ];
      const definitions = await Promise.all(
        files.map(
          async (f) =>
            f + "\n" + (await readFile(join(cwd, "analytics", f), "utf8")),
        ),
      );
      const prompt =
        "Using only these synthetic FlashBoard definitions, author a single JSON Patch operation for semanticView.orders.json. Change the shared Revenue metric from gross sales to sales after refunds. Reuse the existing computed column. Preserve the sum, label, metric ID and dashboards. Include the two dependent dashboard filenames without .json. Do not use tools or publish.\n" +
        definitions.join("\n");
      const schema = {
        type: "object",
        properties: {
          op: { type: "string" },
          path: { type: "string" },
          value: { type: "string" },
          affected: { type: "array", items: { type: "string" } },
        },
        required: ["op", "path", "value", "affected"],
        additionalProperties: false,
      };
      await writeFile(join(author, "schema.json"), JSON.stringify(schema));
      const env = {};
      for (const k of [
        "PATH",
        "HOME",
        "CODEX_HOME",
        "TMPDIR",
        "LANG",
        "USER",
        "SystemRoot",
        "OPENAI_API_KEY",
      ])
        if (process.env[k]) env[k] = process.env[k];
      const task = run(
        "codex",
        [
          "exec",
          "--ignore-user-config",
          "--ephemeral",
          "--skip-git-repo-check",
          "--sandbox",
          "read-only",
          "--output-schema",
          "schema.json",
          "-o",
          "patch.json",
          "-",
        ],
        { cwd: author, env, timeout: 240000 },
      );
      task.child.stdin.end(prompt);
      await task;
      const { affected, ...patch } = JSON.parse(
        await readFile(join(author, "patch.json"), "utf8"),
      );
      assert.deepEqual(affected.sort(), deps);
      assert.deepEqual(patch, {
        op: "replace",
        path: "/metrics/0/field",
        value: "net",
      });
      const candidate = JSON.parse(original);
      candidate.metrics[0].field = patch.value;
      assert.deepEqual(candidate, JSON.parse(changed));
      await writeFile(
        path(),
        original.replace(
          '"field": "gross"',
          '"field": ' + JSON.stringify(patch.value),
        ),
      );
    } finally {
      await rm(author, { recursive: true, force: true });
    }
  } else await writeFile(path(), changed);
  const diff = (await git("diff", "--", metric)).stdout;
  assert(
    diff.includes('-      "field": "gross"') &&
      diff.includes('+      "field": "net"'),
  );
  log("edit", { author: codex ? "Codex" : "fixture", file: metric });
  console.log(diff);

  const plan = async () => {
    step = "validate and plan";
    assert.equal((await command(null, ["validate"])).databaseChecked, false);
    const p = await command(editor, ["plan", "test"]);
    assert.deepEqual(p.modified, ["semanticView.orders"]);
    assert.deepEqual(p.affected, deps);
    assert.deepEqual([p.added, p.proposedDeletes, p.readOnly], [[], [], true]);
    log("plan", {
      modified: p.modified,
      affected: p.affected,
      deletions: p.proposedDeletes.length,
    });
  };
  await plan();
  browser = await chromium.launch({ headless: !watch });
  server = createServer((_, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{font:16px system-ui;color:#12283e;background:#f5f8fc;margin:3vw}
    main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:20px}
    iframe{width:100%;height:640px;border:1px solid #dae4f0;border-radius:14px;background:white}
    h1{letter-spacing:-.04em}h2{font-size:17px;color:#1557b9}</style>
    <h1>Acme / Revenue review</h1><main></main>`);
  });
  await new Promise((resolve, reject) =>
    server
      .once("error", reject)
      .listen(Number(new URL(host).port), "127.0.0.1", resolve),
  );
  const pages = [];
  for (const width of [1440, 390]) {
    const page = await browser.newPage({
      locale: "en-US",
      viewport: { width, height: 940 },
    });
    page.setDefaultTimeout(15000);
    await page.goto(host + "/");
    pages.push(page);
  }
  const live = (board, tenant = "acme") =>
    admin.createEmbed(board.id, policy(tenant));
  async function show(stage, amount, preview) {
    step = stage;
    for (const [index, board] of boards.entries()) {
      const session = await live(board);
      const beta = await live(board, "beta");
      const res = await fetch(
        baseUrl + "/api/dashboards/" + board.id + "/charts/total/query",
        {
          method: "POST",
          headers: {
            Origin: baseUrl,
            Authorization: "Bearer " + beta.token,
            "Content-Type": "application/json",
          },
          body: '{"filters":[]}',
        },
      );
      assert.equal(res.status, 200);
      const { rows } = await res.json();
      assert.deepEqual(
        rows.map((r) => Object.values(r).map(Number)),
        [[amount === 4000 ? 9000 : 8500]],
      );
      for (const page of pages) {
        if (watch) await page.bringToFront();
        const mount = async (id, url, value) => {
          await page.evaluate(
            ({ id, url, label }) => {
              const node = document.createElement("section");
              node.id = id;
              const h = document.createElement("h2");
              h.textContent = label;
              const frame = document.createElement("iframe");
              frame.title = label;
              frame.src = url;
              node.append(h, frame);
              document.querySelector("main").append(node);
            },
            {
              id,
              url,
              label:
                id === "draft" ? "Private draft" : preview ? "Live" : stage,
            },
          );
          const frame = page.frameLocator("#" + id + " iframe");
          const tile = frame.locator(".fb-metric");
          await tile.waitFor();
          assert.equal(
            (await tile.innerText()).trim(),
            value.toLocaleString("en-US"),
          );
          const draft = frame.getByText(/Draft preview/);
          assert.equal(await draft.count(), id === "draft" ? 1 : 0);
          assert.doesNotMatch(
            await frame.locator("body").innerText(),
            /9,?000|8,?500/,
          );
        };
        await page.locator("main").evaluate((n) => n.replaceChildren());
        await mount("live", session.url, amount);
        if (preview) {
          await mount("draft", preview[index].url, 3700);
          assert.equal(
            (
              await page
                .frameLocator("#live iframe")
                .locator(".fb-metric")
                .innerText()
            ).trim(),
            "4,000",
          );
        }
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        if (watch) await pause(1400);
      }
    }
    log(stage, {
      live: amount,
      beta: amount === 4000 ? 9000 : 8500,
      ...(preview ? { draft: 3700 } : {}),
      boards: 2,
      widths: [1440, 390],
    });
  }
  const preview = async () => {
    step = "private preview";
    const result = await command(editor, [
      "preview",
      "test",
      "dashboard.executive",
      "review.json",
      "session.json",
    ]);
    assert.deepEqual(result.affected, deps);
    const file = join(cwd, "session.json");
    assert.equal((await lstat(file)).mode & 0o077, 0);
    const first = JSON.parse(await readFile(file, "utf8"));
    await rm(file);
    const options = {
      dashboardId: boards[1].id,
      expectedVersion: 1,
      validation,
    };
    const client = (token) => createClient({ baseUrl, token });
    const second = await client(editor.token).createProjectPreview(
      result.draftId,
      options,
    );
    await assert.rejects(
      client(publisher.token).createProjectPreview(result.draftId, options),
      (e) =>
        e.code === "PREVIEW_NOT_ALLOWED" || e.code === "INSUFFICIENT_SCOPE",
    );
    await show("Compare", 4000, [first, second]);
    const review = await readFile(join(cwd, "review.json"));
    assert.equal(
      createHash("sha256").update(review).digest("hex"),
      result.sha256,
    );
    assert.equal(await readFile(path(), "utf8"), changed);
    log("fixture approval", { digest: result.sha256 });
    return ["test", "review.json", result.sha256];
  };
  await show("Before", 4000);
  const stale = await preview();
  const apply = (args, denied) =>
    command(publisher, ["apply", ...args], denied);
  await command(editor, ["apply", ...stale], "INSUFFICIENT_SCOPE");
  await writeFile(path(), original);
  await apply(stale, "PROJECT_CHANGED");
  await writeFile(path(), changed);
  const { id, createdAt, updatedAt, ...input } = boards[1];
  input.charts[0].title = "Revenue (USD)";
  await admin.updateDashboard(id, input, { expectedVersion: 1 });
  await apply(stale, "REMOTE_CHANGED");
  assert.equal((await admin.listReleases()).length, 0);
  log("stale review", { releases: 0 });
  const assertRemoteEdit = async () =>
    assert.equal(
      (await admin.getDashboard(id)).charts[0].title,
      "Revenue (USD)",
    );
  await assertRemoteEdit();
  await show("Rejected", 4000);
  cwd = join(root, "fresh");
  await pull();
  assert.equal(await readFile(path(), "utf8"), original);
  await writeFile(path(), changed);
  await plan();
  const approval = await preview();
  assert.notEqual(stale[2], approval[2]);
  assert.equal((await apply(approval)).status, "published");
  assert.equal((await apply(approval)).status, "unchanged");
  assert.equal((await admin.listReleases()).length, 1);
  log("apply", { first: "published", retry: "unchanged", releases: 1 });
  await assertRemoteEdit();
  await show("Published", 3700);
  assert.equal(
    (await command(publisher, ["rollback", ...approval])).status,
    "rolledBack",
  );
  await assertRemoteEdit();
  await show("Restored", 4000);
}
try {
  await exercise();
} catch (error) {
  // Playwright and CLI errors can contain private session URLs. Never echo them.
  const code = /^[A-Z_]+$/.test(error.code) ? error.code : "CHECK_FAILED";
  console.error(
    "Stopped at " +
      step +
      " (" +
      code +
      "). No private session data was printed.",
  );
  process.exitCode = 1;
} finally {
  server?.close();
  await browser?.close();
  await dispose()
    .then(() => rm(root, { recursive: true, force: true }))
    .catch(() => {
      console.error(
        "Cleanup incomplete. Check this local directory privately",
        root,
      );
      process.exitCode = 1;
    });
}
