import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("Cursor Agent entry is local, opt-in and never replaces a project configuration", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "cursor demo "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [resolve("plugins/flashboard/cursor.mjs"), ...args],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, FLASHBOARD_TOKEN: "fixture-only" },
      },
    );
  const file = join(cwd, ".cursor/mcp.json");
  const preview = run();
  assert.equal(preview.status, 0);
  assert.deepEqual(JSON.parse(preview.stdout), {
    mcpServers: {
      flashboard: {
        command: process.execPath,
        args: [resolve("plugins/flashboard/start.mjs")],
      },
    },
  });
  assert.equal(run("--force").status, 2);
  assert.equal(existsSync(file), false);
  assert.equal(run("--install").status, 0);
  assert.equal(readFileSync(file, "utf8"), preview.stdout);
  if (process.platform !== "win32")
    assert.equal(statSync(file).mode & 0o777, 0o600);
  const other = '{"mcpServers":{"existing":{"command":"example"}}}';
  writeFileSync(file, other);
  const conflict = run("--install");
  assert.equal(conflict.status, 1);
  assert.equal(conflict.stdout, preview.stdout);
  assert.equal(readFileSync(file, "utf8"), other);
});
