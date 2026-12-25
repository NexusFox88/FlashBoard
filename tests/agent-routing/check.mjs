// Opt-in. The normal CI suite must not spend model credits.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const run = promisify(execFile);
const prompts = JSON.parse(
  await readFile(new URL("prompts.json", import.meta.url), "utf8"),
);
export function classify(events, expected) {
  const items = events
    .filter((e) => e.type === "item.completed")
    .map((e) => e.item);
  const name = items
    .filter((x) => x.type === "agent_message")
    .at(-1)
    ?.text.trim()
    .toLowerCase()
    .replace(/^[. *`]+|[. *`]+$/g, "");
  if (!name) throw Error("Incomplete agent turn");
  const commands = items.filter(
    (x) => x.type === "command_execution" && x.exit_code === 0,
  );
  const opened = [
    ...new Set(
      commands.flatMap((x) =>
        [...x.command.matchAll(/flashboard(?:-[a-z-]+)?(?=\/SKILL\.md)/g)].map(
          (m) => m[0],
        ),
      ),
    ),
  ].sort();
  const answer =
    Object.hasOwn(prompts, name) || name === "flashboard" ? name : "other";
  const pass =
    answer === expected &&
    (expected === "none"
      ? opened.length === 0
      : opened.length === 1 && opened[0] === expected);
  return { expected, opened, answer, actions: commands.length, pass };
}
async function check(prompt, expected) {
  const cwd = await mkdtemp(join(tmpdir(), "fb-route-"));
  try {
    await cp(
      new URL("../../skills/", import.meta.url),
      join(cwd, ".agents/skills"),
      { recursive: true },
    );
    const task =
      prompt +
      "\nRouting assessment only. Consider only the installed project Skills in .agents/skills. Decide from their descriptions before opening any file. If one directly fits, use cat on that single SKILL.md. If none fits or the task belongs to another tool, return NONE without any tool calls. Do not implement the task, browse or inspect other files. Output just its exact name or NONE.";
    const taskRun = run(
      "codex",
      [
        "exec",
        "--ephemeral",
        "--ignore-user-config",
        "--sandbox",
        "read-only",
        "--skip-git-repo-check",
        "--json",
        "-c",
        'model_reasoning_effort="low"',
        task,
      ],
      { cwd, timeout: 120000, maxBuffer: 4194304 },
    );
    // Codex accepts additional instructions on stdin and waits for EOF.
    taskRun.child.stdin.end();
    const { stdout } = await taskRun;
    return classify(
      stdout
        .split("\n")
        .filter((l) => l.startsWith("{"))
        .map((l) => JSON.parse(l)),
      expected,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv[2] !== "--run")
    throw Error("Pass --run to start 60 billed Codex CLI sessions.");
  let id = 0,
    correct = 0,
    falsePositives = 0;
  for (const [expected, tasks] of Object.entries(prompts)) {
    for (const prompt of tasks) {
      let row;
      try {
        row = await check(prompt, expected);
      } catch {
        console.error("Incomplete sample at task", id + 1);
        process.exitCode = 2;
        break;
      }
      if (expected === "none") falsePositives += Number(!row.pass);
      else correct += Number(row.pass);
      console.log(JSON.stringify({ id: ++id, ...row }));
    }
    if (process.exitCode) break;
  }
  if (!process.exitCode) {
    assert.equal(id, 60);
    console.error(
      JSON.stringify({ correct, positive: 40, falsePositives, negative: 20 }),
    );
    if (correct < 36 || falsePositives > 1) process.exitCode = 1;
  }
}
