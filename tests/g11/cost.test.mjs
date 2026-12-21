// No external database configuration. All writes target this test's own
// disposable PostgreSQL container, with stats enabled only for its lifetime.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { uncachedCost } from "../../scripts/embedded-load.mjs";

test(
  "G11: reconcile the 48 live queries with PostgreSQL counters in a fresh container",
  { timeout: 90000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "fb-cost-"));
    t.after(() => rm(dir, { force: true, recursive: true }));
    const secret = () => randomBytes(24).toString("hex");
    const docker = (args, options = {}) =>
      execFileSync("docker", args, { encoding: "utf8", ...options }).trim();
    const id = docker(
      [
        "run",
        "-d",
        "--rm",
        "-p",
        "127.0.0.1::5432",
        "-e",
        "POSTGRES_PASSWORD",
        "postgres:17",
        "-c",
        "shared_preload_libraries=pg_stat_statements",
      ],
      { env: { ...process.env, POSTGRES_PASSWORD: secret() } },
    );
    t.after(() => {
      docker(["stop", id]);
    });
    for (let i = 0; ; i++) {
      try {
        docker(["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]);
        break;
      } catch (e) {
        if (i === 44) throw e;
        await wait(500);
      }
    }
    const password = secret();
    const setup = await readFile("docs/acceptance/g11-workload.sql", "utf8");
    docker(
      ["exec", "-i", id, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1"],
      {
        input: `CREATE EXTENSION pg_stat_statements;
    CREATE ROLE fixture_reader LOGIN PASSWORD '${password}';
    ALTER ROLE fixture_reader SET default_transaction_read_only = on;
    ${setup}`,
      },
    );
    const port = docker(["port", id, "5432/tcp"]).split(":").at(-1);
    const env = {
      PATH: process.env.PATH,
      TEST_DATABASE_URL: `postgresql://fixture_reader:${password}@127.0.0.1:${port}/postgres`,
    };
    const prefix = join(dir, "load"),
      cost = join(dir, "cost.jsonl");
    const monitor = spawn(
      process.execPath,
      ["scripts/observe-query-cost.mjs", cost],
      { env, stdio: ["pipe", "pipe", "inherit"] },
    );
    const done = once(monitor, "exit");
    try {
      const [message] = await Promise.race([
        once(monitor.stdout, "data"),
        done,
      ]);
      assert.match(String(message), /^Ready/);
      const { trialId } = JSON.parse(
        (await readFile(cost, "utf8")).split("\n")[0],
      );
      assert.match(trialId, /^[a-f0-9-]{36}$/);
      await promisify(execFile)(
        process.execPath,
        ["scripts/embedded-load-smoke.mjs", prefix, "smoke", trialId],
        { env, timeout: 30000 },
      );
    } finally {
      monitor.stdin.end("\n");
      assert.equal((await done)[0], 0);
    }
    const [header, ...rows] = (await readFile(cost, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const report = JSON.parse(await readFile(prefix + "-1.json", "utf8"));
    assert.equal(header.trialId, report.trialId);
    assert.equal(report.mode, "smoke");
    assert.equal(report.counts.ok, 40);
    assert.equal(report.warmupFailures, 0);
    const summary = uncachedCost([report], rows);
    assert.equal(summary.executions, 48);
    assert.equal(summary.phases[0].warmup.executions, 8);
    assert.equal(summary.phases[0].measured.executions, 40);
    t.diagnostic(JSON.stringify(summary));
  },
);
