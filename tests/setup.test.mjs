import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, readdir, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const run = promisify(execFile);
const script = resolve("scripts/setup.mjs");
test("setup help and unsupported arguments never generate credentials or files", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "flashboard-setup-args-"));
  try {
    for (const flag of ["--help", "-h"]) {
      const result = await run(process.execPath, [script, flag], { cwd });
      assert.match(result.stdout, /Usage:/);
      assert.equal(result.stderr, "");
    }
    for (const args of [
      ["--dry-run"],
      ["--force"],
      ["--help", "extra"],
      ["private-argument"],
    ]) {
      await assert.rejects(
        run(process.execPath, [script, ...args], { cwd }),
        (error) => {
          assert.equal(error.code, 1);
          assert.equal(error.stdout, "");
          assert.match(error.stderr, /Usage:/);
          assert.ok(!error.stderr.includes("private-argument"));
          return true;
        },
      );
    }
    assert.deepEqual(await readdir(cwd), []);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
test("setup creates private secrets once and preserves the exact existing configuration", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "flashboard-setup-create-"));
  try {
    const result = await run(process.execPath, [script], { cwd });
    const path = join(cwd, ".env");
    const original = await readFile(path, "utf8");
    const entries = Object.fromEntries(
      original
        .split("\n")
        .filter((line) => line && !line.startsWith("#"))
        .map((line) => {
          const split = line.indexOf("=");
          return [line.slice(0, split), line.slice(split + 1)];
        }),
    );
    assert.match(entries.ADMIN_TOKEN, /^[a-f0-9]{64}$/);
    assert.match(entries.TOKEN_SECRET, /^[a-f0-9]{64}$/);
    assert.notEqual(entries.ADMIN_TOKEN, entries.TOKEN_SECRET);
    assert.equal(Buffer.from(entries.CONNECTION_KEY, "base64").length, 32);
    for (const key of ["ADMIN_TOKEN", "TOKEN_SECRET", "CONNECTION_KEY"]) {
      assert.ok(!result.stdout.includes(entries[key]));
      assert.ok(!result.stderr.includes(entries[key]));
    }
    if (process.platform !== "win32")
      assert.equal((await stat(path)).mode & 0o777, 0o600);
    await assert.rejects(run(process.execPath, [script], { cwd }), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /left unchanged/);
      return true;
    });
    assert.equal(await readFile(path, "utf8"), original);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
