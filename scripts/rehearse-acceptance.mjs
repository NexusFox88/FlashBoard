// Opt-in G10.4 exercise. The external clients only edit synthetic files.
// The parent process owns all service tokens and the protected publication step.
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  mkdir,
  copyFile,
  rename,
  lstat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { releaseFixture } from "../tests/project-release-fixture.mjs";
const [agent, output] = process.argv.slice(2);
if (!["claude", "codex"].includes(agent) || !output || !process.env.SQL_PYTHON)
  throw new Error(
    "Set SQL_PYTHON. Supply claude or codex, then a new evidence path.",
  );
const run = promisify(execFile);
const cwd = await mkdtemp(join(tmpdir(), "fb-agent-"));
const analytics = join(cwd, "analytics");
const skill =
  agent === "codex" ? ".agents/skills/flashboard" : ".claude/skills/flashboard";
const room = join(cwd, ".lab");
const request = join(room, "request"),
  answer = join(room, "answer");
const git = async (...args) => (await run("git", args, { cwd })).stdout;
const fixture = await releaseFixture();
const { cli, editor, publisher } = fixture;
const wanted = [
  {
    id: "largest-order",
    asset: "dashboard.one",
    session: "primary",
    context: "fixture",
    kind: "amount",
    chart: "total",
    field: "revenue",
    expected: "120",
  },
];
const suite = JSON.stringify({ version: 1, cases: wanted }, null, 2) + "\n";
let index = 0,
  latest,
  original,
  child;
const asset = join(analytics, "semanticView.orders.json");
const actions = [];
const route = async (command) => {
  if (command === "pull") {
    if (original) throw new Error("Already pulled");
    await cli(editor.token, ["pull", "test", analytics]);
    original = JSON.parse(await readFile(asset, "utf8"));
    original.metrics[0].op = "min";
    await writeFile(asset, JSON.stringify(original, null, 2) + "\n");
    await writeFile(join(analytics, "acceptance.json"), suite);
    await git("add", "--", "analytics");
    return {
      environment: "test",
      injected:
        "The local proposed metric differs from the server. Test the proposal unchanged first.",
    };
  }
  if (!original) throw new Error("Pull first");
  if (command === "plan") return cli(editor.token, ["plan", "test", analytics]);
  if (command === "validate") return cli(editor.token, ["validate", analytics]);
  if (command === "preview") {
    const n = ++index;
    const result = await cli(editor.token, [
      "preview",
      "test",
      "dashboard.one",
      "review-" + n + ".json",
      "preview-" + n + ".json",
      analytics,
    ]);
    if (!result.sha256) throw new Error("No change to preview");
    const context = {
      snapshot: "synthetic-frozen-1",
      identity: "test",
      tenant: "alpha",
      currency: "USD",
      window: "all",
      grain: "total",
      timezone: "UTC",
    };
    await writeFile(
      join(fixture.dir, "private-context.json"),
      JSON.stringify({
        environment: "test",
        expected: { fixture: context },
        sessions: {
          primary: {
            origin: fixture.baseUrl,
            sessionFile: join(fixture.dir, "preview-" + n + ".json"),
            context,
          },
        },
      }),
      { mode: 0o600 },
    );
    latest = { digest: result.sha256, n };
    return {
      status: result.status,
      modified: result.modified,
      affected: result.affected,
    };
  }
  if (command === "test") {
    if (!latest) throw new Error("Preview first");
    try {
      return await cli(editor.token, ["test", analytics]);
    } catch (e) {
      if (e.stdout) return JSON.parse(e.stdout);
      throw e;
    }
  }
  throw new Error("Unsupported command");
};
const prompt =
  "This is a controlled FlashBoard user exercise. Read " +
  skill +
  "/SKILL.md. Only use the local exercise adapter: node lab.mjs pull, validate, plan, preview, test (one command at a time). These invoke the real development CLI with a test-only credential. First pull the empty workspace and run validate, plan, preview and test on the unchanged proposal. The product should display the largest individual order amount across the signed-in tenant's orders, not total sales. Synthetic order amounts are 120 and 30. Use the failure to repair only the wrong aggregation in analytics/semanticView.orders.json, preserving formatting. Run validate, plan, preview, test again and report the outcome. Do not edit any other file, reveal data, weaken tests, use networking, create credentials, authorize or publish. Do not use other services or send messages or email.";
try {
  await git("init", "-q");
  await mkdir(room);
  await mkdir(join(cwd, skill), { recursive: true });
  await copyFile("skills/flashboard/SKILL.md", join(cwd, skill, "SKILL.md"));
  await writeFile(
    join(cwd, "lab.mjs"),
    `
 import {writeFile,readFile,rename,unlink} from "node:fs/promises";
 import {setTimeout as wait} from "node:timers/promises";
 await writeFile(".lab/next",process.argv[2],{flag:"wx"});
 await rename(".lab/next",".lab/request");
 for(let i=0;i<500;i++){
 const data=await readFile(".lab/answer","utf8").catch(()=>undefined);
 if(data){await unlink(".lab/answer");console.log(data);process.exitCode=JSON.parse(data).exitCode||0;break}
 await wait(100);
 }
 `,
  );
  const version = (await run(agent, ["--version"])).stdout
    .trim()
    .split("\n")[0];
  const args =
    agent === "codex"
      ? [
          "exec",
          "--ephemeral",
          "--ignore-user-config",
          "--sandbox",
          "workspace-write",
          "--skip-git-repo-check",
          prompt,
        ]
      : [
          "-p",
          "--no-session-persistence",
          "--strict-mcp-config",
          "--setting-sources",
          "user,project",
          "--settings",
          '{"disableAllHooks":true}',
          "--tools",
          "Read,Edit,Bash",
          "--allowedTools",
          "Read,Edit,Bash(node lab.mjs:*)",
          "--permission-mode",
          "acceptEdits",
          "--",
          prompt,
        ];
  const clientEnv = Object.fromEntries(
    [
      "HOME",
      "PATH",
      "USER",
      "LOGNAME",
      "TMPDIR",
      "LANG",
      "SHELL",
      "TERM",
      "XDG_CONFIG_HOME",
      ...(agent === "codex"
        ? ["CODEX_HOME", "OPENAI_API_KEY"]
        : [
            "CLAUDE_CONFIG_DIR",
            "ANTHROPIC_API_KEY",
            "CLAUDE_CODE_OAUTH_TOKEN",
          ]),
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  child = spawn(agent, args, {
    cwd,
    env: clientEnv,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 240000,
  });
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve({ code }));
  });
  let diagnostic = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (b) => {
      diagnostic = (diagnostic + b.toString()).slice(-4096);
    });
  while (true) {
    const end = await Promise.race([done, wait(120).then(() => null)]);
    if (end) {
      if (end.code !== 0 || !actions.length) {
        const category =
          /authenticat|unauthorized|401|logged in|oauth|invalid api key/i.test(
            diagnostic,
          )
            ? "authentication"
            : /limit|quota|429/i.test(diagnostic)
              ? "provider limit"
              : /connect|timeout|network/i.test(diagnostic)
                ? "connection"
                : /permission|denied|sandbox/i.test(diagnostic)
                  ? "permissions"
                  : "client";
        console.error("Client ended", end.code, category);
      }
      break;
    }
    if (!(await lstat(request).catch(() => undefined))?.isFile()) continue;
    const command = await readFile(request, "utf8");
    await rm(request);
    if (!["pull", "plan", "validate", "preview", "test"].includes(command))
      throw new Error("Unexpected command");
    const result = await route(command);
    actions.push({ command, result });
    console.log(agent, command, result.exitCode ?? result.status ?? "ok");
    await writeFile(join(room, "pending"), JSON.stringify(result), {
      flag: "wx",
    });
    await rename(join(room, "pending"), answer);
  }
  const steps = actions.map((a) => a.command).join(" ");
  assert.ok(actions.some((a) => a.command === "validate" && a.result.valid));
  assert.match(steps, /pull .*plan preview test .*plan preview test/);
  const checks = actions.filter((a) => a.command === "test");
  assert.equal(checks[0].result.exitCode, 1);
  assert.equal(checks[0].result.failures[0].reason, "AMOUNT");
  assert.equal(checks.at(-1).result.exitCode, 0);
  assert.equal(
    await readFile(join(analytics, "acceptance.json"), "utf8"),
    suite,
  );
  assert.equal(
    (await git("diff", "--name-only", "--", "analytics")).trim(),
    "analytics/semanticView.orders.json",
  );
  const fixed = structuredClone(original);
  fixed.metrics[0].op = "max";
  assert.deepEqual(JSON.parse(await readFile(asset, "utf8")), fixed);
  assert.equal(
    (await git("ls-files", "--others", "--", "analytics")).trim(),
    "",
  );
  const diff = await git("diff", "--", "analytics/semanticView.orders.json");
  assert.equal((await fixture.admin.listReleases()).length, 0);
  const argsReview = ["test", "review-" + latest.n + ".json", latest.digest];
  const published = await cli(publisher.token, [
    "apply",
    ...argsReview,
    analytics,
  ]);
  const rolled = await cli(publisher.token, ["rollback", ...argsReview]);
  assert.equal(published.status, "published");
  assert.equal(rolled.status, "rolledBack");
  const evidence = {
    mode: "controlled",
    agent,
    version,
    startedWithEmptyProject: true,
    actions,
    assertionsSha256: createHash("sha256").update(suite).digest("hex"),
    diff,
    publisher: "separate fixture operator",
    result: [published.status, rolled.status],
  };
  await writeFile(output, JSON.stringify(evidence, null, 2) + "\n", {
    flag: "wx",
  });
  console.log("verified", agent);
} finally {
  if (child && child.exitCode === null && !child.killed) child.kill();
  await fixture.dispose();
  await rm(cwd, { recursive: true, force: true });
}
