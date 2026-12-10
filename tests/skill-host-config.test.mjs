import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  stat,
  copyFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";

test("host helper transfers private credentials without output and refuses overwrite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-host-config-"));
  const token = randomBytes(32).toString("hex");
  try {
    await mkdir(join(dir, "host"));
    await mkdir(join(dir, "analytics-service"));
    await copyFile(
      resolve("packages/cli/templates/.env.example"),
      join(dir, "host/.env.example"),
    );
    await writeFile(
      join(dir, "analytics-service/.env"),
      `ADMIN_TOKEN=${token}\nPUBLIC_APP_URL=http://localhost:4170\n`,
    );
    const policy = [
      { field: "tenant_id", operator: "eq", value: "sample-tenant" },
    ];
    await writeFile(join(dir, "policy.json"), JSON.stringify(policy));
    const invoke = () =>
      spawnSync(
        process.execPath,
        [
          resolve("skills/flashboard/scripts/configure-host.mjs"),
          "host",
          "dashboard-test",
          "policy.json",
        ],
        { cwd: dir, env: { PATH: process.env.PATH }, encoding: "utf8" },
      );
    const result = invoke();
    assert.equal(result.status, 0, result.stderr);
    assert.equal((result.stdout + result.stderr).includes(token), false);
    const before = await readFile(join(dir, "host/.env"), "utf8");
    const values = parseEnv(before);
    assert.equal(values.FLASHBOARD_ADMIN_TOKEN, token);
    assert.deepEqual(JSON.parse(values.FLASHBOARD_ROW_FILTERS), policy);
    assert.equal(values.FLASHBOARD_DASHBOARD_ID, "dashboard-test");
    assert.equal((await stat(join(dir, "host/.env"))).mode & 0o777, 0o600);
    assert.match(
      await readFile(join(dir, "host/.gitignore"), "utf8"),
      /^\.env$/m,
    );
    const second = invoke();
    assert.equal(second.status, 1);
    assert.equal(JSON.parse(second.stderr).error.code, "CONFIG_EXISTS");
    assert.equal(await readFile(join(dir, "host/.env"), "utf8"), before);
    assert.equal((second.stdout + second.stderr).includes(token), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
