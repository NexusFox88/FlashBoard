import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { createServer } from "../apps/server/dist/index.js";
const run = promisify(execFile);
test("skill runner connects using private config, ignores executable env injection and redacts config errors", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-skill-"));
  let server;
  const token = randomBytes(32).toString("hex");
  try {
    await mkdir(join(dir, "node_modules/@flash_board"), { recursive: true });
    await symlink(
      resolve("packages/cli"),
      join(dir, "node_modules/@flash_board/cli"),
      "dir",
    );
    await mkdir(join(dir, "analytics-service"));
    server = await createServer({
      port: 0,
      publicAppUrl: "http://localhost:4170",
      adminToken: token,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      dataDir: join(dir, "data"),
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${server.address().port}`;
    await writeFile(
      join(dir, "analytics-service/.env"),
      `ADMIN_TOKEN=${token}\nPUBLIC_APP_URL=${url}\n`,
      { mode: 0o600 },
    );
    await writeFile(
      join(dir, ".flashboard.env"),
      `NODE_OPTIONS=--not-a-real-node-option\nPATH=/not-a-path\n`,
      { mode: 0o600 },
    );
    const command = resolve("skills/flashboard/scripts/flashboard.mjs");
    const options = { cwd: dir, env: { PATH: process.env.PATH } };
    const result = await run(
      process.execPath,
      [command, "connections", "list"],
      options,
    );
    assert.deepEqual(JSON.parse(result.stdout), []);
    assert(!result.stdout.includes(token));
    assert(!result.stderr.includes(token));
    const overridden = await run(process.execPath, [command, "version"], {
      ...options,
      env: { ...options.env, FLASHBOARD_URL: "http://unused.invalid" },
    });
    assert.equal(JSON.parse(overridden.stdout).version, "0.1.2");
    await assert.rejects(
      run(process.execPath, [command, "connections", "list"], {
        ...options,
        env: { ...options.env, FLASHBOARD_CONFIG: "missing-private-config" },
      }),
      (error) => {
        assert.equal(JSON.parse(error.stderr).error.code, "CONFIG_ERROR");
        assert(!error.stderr.includes(token));
        return true;
      },
    );
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
    await rm(dir, { recursive: true, force: true });
  }
});
