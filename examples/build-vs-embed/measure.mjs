import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const count = (file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((s) => s.trim()).length;
const result = {};
for (const arm of ["direct", "flashboard"]) {
  const gross = arm + "-gross.mjs",
    net = arm + "-net.mjs";
  const diff = spawnSync(
    "git",
    ["diff", "--no-index", "--numstat", "--", gross, net],
    { encoding: "utf8" },
  );
  assert.equal(diff.status, 1);
  const [added, removed] = diff.stdout.split("\t").map(Number);
  result[arm] = { gross: count(gross), net: count(net), added, removed };
}
result.host = count("host.mjs");
console.log(JSON.stringify(result));
if (process.argv.includes("--check")) {
  const saved = JSON.parse(readFileSync("results.json", "utf8"));
  assert.deepEqual(saved.lines, result);
  for (const arm of ["direct", "flashboard"]) {
    for (const stage of ["gross", "net", "restore"]) {
      const trial = saved.runs.find((r) => r.arm === arm && r.stage === stage);
      assert.equal(new Set(trial.passed).size, 11);
      assert.equal(trial.failed, undefined);
    }
  }
}
