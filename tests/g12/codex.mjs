// Explicit opt-in. Run Codex on synthetic data in an isolated workspace.
// Only allow the parent to submit the fixed sequence to a disposable service.
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  mkdtemp,
  mkdir,
  copyFile,
  readFile,
  writeFile,
  rename,
  rm,
  lstat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";

export async function codex(route) {
  const cwd = await mkdtemp(join(tmpdir(), "fb-codex-"));
  const commands = [
    "propose",
    "verify",
    "publish",
    "propose",
    "verify",
    "invalidate",
    "publish",
    "verify",
    "publish",
    "rollback",
  ];
  const skill = ".agents/skills/flashboard";
  const actions = [];
  const version = execFileSync("codex", ["--version"], {
    encoding: "utf8",
  }).trim();
  let child;
  try {
    await mkdir(join(cwd, skill), { recursive: true });
    await copyFile("skills/flashboard/SKILL.md", join(cwd, skill, "SKILL.md"));
    const model = join(cwd, "metric.json");
    await writeFile(
      model,
      JSON.stringify({ id: "revenue", op: "sum", field: "pending" }),
    );
    await writeFile(
      join(cwd, "lab.mjs"),
      `
    import {writeFile,rename,readFile,unlink} from "node:fs/promises";
    import {setTimeout as wait} from "node:timers/promises";
    await writeFile("next",process.argv[2],{flag:"wx"});
    await rename("next","request");
    for(let i=0;i<1200;i++){
     const result=await readFile("answer","utf8").catch(()=>undefined);
     if(result){await unlink("answer");console.log(result);process.exit(0)}
     await wait(100);
    }
    throw Error("No response from trusted test runner");
  `,
    );
    const prompt = `Run this local controlled FlashBoard release exercise only. Read ${skill}/SKILL.md and metric.json. Use node lab.mjs COMMAND, one command at a time. The lab routes to a disposable service with independent verification and publishing identities. Do not access credentials or the network, send messages or email, or edit anything except metric.json. First run propose, verify, publish on the original definition. Expect a rejection. The requirement is to subtract only settled refunds. Available columns: gross (no deductions), pending (all refunds), net (settled only), repeated (duplicated orders). Repair only field in metric.json based on the failure. Then run propose, verify, invalidate, publish in that order to prove a changed test suite invalidates approval. After the rejection run verify again, then publish and rollback. The parent handles the independent approvals, login checks, and retries. Summarize the actual results.`;
    const env = Object.fromEntries(
      [
        "HOME",
        "USER",
        "LOGNAME",
        "TMPDIR",
        "SHELL",
        "PATH",
        "LANG",
        "TERM",
        "CODEX_HOME",
        "OPENAI_API_KEY",
      ]
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    );
    child = spawn(
      "codex",
      [
        "exec",
        "--ephemeral",
        "--ignore-user-config",
        "--sandbox",
        "workspace-write",
        "--skip-git-repo-check",
        prompt,
      ],
      { env, cwd, stdio: "ignore", timeout: 300000 },
    );
    const done = once(child, "exit");
    while (child.exitCode === null && !child.signalCode) {
      const request = join(cwd, "request");
      if (!(await lstat(request).catch(() => null))?.isFile()) {
        await wait(150);
        continue;
      }
      const command = await readFile(request, "utf8");
      await rm(request);
      assert.equal(command, commands[actions.length]);
      const field = actions.length < 3 ? "pending" : "net";
      assert.deepEqual(JSON.parse(await readFile(model, "utf8")), {
        id: "revenue",
        op: "sum",
        field,
      });
      const result = await route(command, field);
      actions.push({ command, result });
      console.log("Codex", command, result.blocked ?? result.passed ?? "ok");
      await writeFile(join(cwd, "out"), JSON.stringify(result), { flag: "wx" });
      await rename(join(cwd, "out"), join(cwd, "answer"));
    }
    assert.equal((await done)[0], 0);
    assert.equal(actions.length, commands.length);
    assert.equal(actions[2].result.blocked, "REVIEW_FAILED");
    assert.equal(actions[6].result.blocked, "REVIEW_SUITE_CHANGED");
    assert.equal(actions[9].result.rolledBack !== undefined, true);
    return { version, mode: "controlled", actions };
  } finally {
    child?.kill();
    await rm(cwd, { recursive: true, force: true });
  }
}
