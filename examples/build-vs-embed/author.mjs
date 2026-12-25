import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const run = promisify(execFile);
const [arm, revision, base, feedback] = process.argv.slice(2);
if (
  !["direct", "flashboard"].includes(arm) ||
  !["gross", "net"].includes(revision) ||
  (!base && revision === "net")
)
  throw Error(
    "Expected direct|flashboard gross|net [previous module] [failure code]",
  );
if (feedback && !/^[A-Z_]{2,64}$/.test(feedback))
  throw Error("Use a public check ID only");
const read = (f) => readFile(f, "utf8");
const prompt = [
  await read("brief.txt"),
  await read("orders.sql"),
  await read(arm + ".txt"),
  revision === "gross"
    ? "Initial implementation. Revenue is SUM(gross)."
    : "Maintenance task. Change Revenue to SUM(net) after refunds in both data and CSV. Preserve all other behavior. Make the smallest change.",
  base ? "Existing source:\n" + (await read(base)) : "",
  feedback ? "Repair the failed acceptance check " + feedback : "",
].join("\n");
const dir = await mkdtemp(join(tmpdir(), "analytics-author-"));
const env = Object.fromEntries(
  ["PATH", "HOME", "USER", "TMPDIR", "LANG", "CODEX_HOME", "OPENAI_API_KEY"]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
);
const model = "gpt-6.1-terra";
try {
  await writeFile(
    join(dir, "schema.json"),
    JSON.stringify({
      type: "object",
      properties: { source: { type: "string" } },
      required: ["source"],
      additionalProperties: false,
    }),
  );
  const args = [
    "exec",
    "--model",
    model,
    "-c",
    'model_reasoning_effort="medium"',
    "--ignore-user-config",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "--ephemeral",
    "--output-schema",
    "schema.json",
    "-o",
    "candidate.json",
    "-",
  ];
  const start = performance.now();
  const task = run("codex", args, { cwd: dir, env, timeout: 300000 });
  task.child.stdin.end(prompt);
  try {
    await task;
  } catch {
    // The subprocess can echo private user settings in its diagnostics.
    throw new Error(
      "Codex generation failed. Check CLI login, model availability and timeout.",
    );
  }
  const seconds = Number(((performance.now() - start) / 1000).toFixed(2));
  const { source } = JSON.parse(await read(join(dir, "candidate.json")));
  const file = arm + "-" + revision + (feedback ? "-retry" : "") + ".mjs";
  await writeFile(file, source.trim() + "\n", { flag: "wx" });
  console.log(
    JSON.stringify({
      arm,
      revision,
      model,
      seconds,
      feedback: feedback || null,
      file,
    }),
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
