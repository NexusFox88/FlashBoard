import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const cli = resolve("packages/cli/dist/index.js");
function validate(path, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [cli, "dashboard", "validate", path],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE") reject(error);
    });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}
test("CLI bounds UTF-8 JSON input from files and stdin before parsing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-input-"));
  try {
    // Multibyte text ensures the bound applies to bytes, not string length.
    const oversized = '"' + "界".repeat(350000) + 'private-input"';
    const path = join(dir, "definition.json");
    await writeFile(path, oversized);
    for (const result of [
      await validate(path),
      await validate("-", oversized),
    ]) {
      assert.equal(result.code, 1);
      assert.equal(result.stdout, "");
      assert.equal(JSON.parse(result.stderr).error.code, "INPUT_TOO_LARGE");
      assert.ok(!result.stderr.includes("private-input"));
      assert.ok(!result.stderr.includes(dir));
    }
    // Exactly 1 MiB is accepted by the byte reader and reaches JSON parsing.
    const boundary = await validate("-", " ".repeat(1024 * 1024));
    assert.equal(JSON.parse(boundary.stderr).error.code, "INVALID_JSON");
    const valid = {
      title: "Example",
      charts: [
        {
          id: "metric",
          title: "Total",
          type: "metric",
          query: {
            datasetId: "dataset",
            metrics: [{ op: "count", as: "total" }],
          },
        },
      ],
    };
    const result = await validate("-", JSON.stringify(valid));
    assert.equal(result.code, 0);
    assert.equal(JSON.parse(result.stdout).valid, true);
    assert.equal(result.stderr, "");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
