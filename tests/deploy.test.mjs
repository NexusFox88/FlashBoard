import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

test("deploy creates private independent configuration for registry images without overwriting or starting services", async () => {
  const parent = await mkdtemp(join(tmpdir(), "flashboard-deploy-"));
  const run = (...args) =>
    execFileSync(process.execPath, ["packages/cli/dist/index.js", ...args], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, FLASHBOARD_TIMEOUT_MS: "invalid" },
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
    const destination = join(parent, "instance");
    const result = JSON.parse(run("deploy", destination));
    assert.equal(result.started, false);
    const env = await readFile(join(destination, ".env"), "utf8");
    assert.equal((await stat(join(destination, ".env"))).mode & 0o777, 0o600);
    assert.equal((await stat(destination)).mode & 0o777, 0o700);
    const values = Object.fromEntries(
      env
        .split("\n")
        .filter((s) => s.includes("="))
        .map((s) => [s.slice(0, s.indexOf("=")), s.slice(s.indexOf("=") + 1)]),
    );
    assert.match(values.ADMIN_TOKEN, /^[a-f0-9]{64}$/);
    assert.notEqual(values.ADMIN_TOKEN, values.TOKEN_SECRET);
    assert.equal(Buffer.from(values.CONNECTION_KEY, "base64").length, 32);
    assert(!JSON.stringify(result).includes(values.ADMIN_TOKEN));
    const yaml = await readFile(join(destination, "compose.yaml"), "utf8");
    const version = JSON.parse(await readFile("package.json", "utf8")).version;
    assert(yaml.includes(`image: ghcr.io/nexusfox88/flashboard:${version}\n`));
    assert.doesNotMatch(yaml, /\bbuild:/);
    assert.throws(() => run("deploy", destination));
    assert.equal(await readFile(join(destination, ".env"), "utf8"), env);
    const second = join(parent, "other");
    run("deploy", second);
    assert.notEqual(await readFile(join(second, ".env"), "utf8"), env);
    assert.throws(() => run("deploy", join(parent, "invalid"), "--force"));
    await assert.rejects(stat(join(parent, "invalid")));
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
