import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { readFile } from "node:fs/promises";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import assert from "node:assert/strict";
import { provision } from "./provision.mjs";
const run = promisify(execFile);
async function port() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const result = String(server.address().port);
  server.close();
  await once(server, "close");
  return result;
}
const secret = () => randomBytes(32).toString("hex");
const env = {
  ...process.env,
  PG_OWNER: secret(),
  PG_READER: secret(),
  BOOTSTRAP: secret(),
  SIGNING: secret(),
  ENCRYPTION: randomBytes(32).toString("base64"),
  BI_PORT: await port(),
  APP_PORT: await port(),
};
while (env.APP_PORT === env.BI_PORT) env.APP_PORT = await port();
const base = "http://127.0.0.1:" + env.BI_PORT;
const origin = "http://127.0.0.1:" + env.APP_PORT;
const project = "fb-next-" + secret().slice(0, 10);
if (process.argv[2] === "--cleanup") {
  const id = process.argv[3];
  if (!/^fb-next-[0-9a-f]{10}$/.test(id))
    throw Error("Expected a printed fb-next project ID");
  await run(
    "docker",
    ["compose", "-f", "compose.yaml", "-p", id, "down", "-v"],
    { env },
  );
  process.exit(0);
}
async function compose(args, input = "") {
  const task = run(
    "docker",
    ["compose", "-f", "compose.yaml", "-p", project, ...args],
    { env, timeout: 360000, maxBuffer: 8 * 1024 * 1024 },
  );
  task.child.stdin.on("error", () => {});
  task.child.stdin.end(input);
  return (await task).stdout.trim();
}
async function ready(url) {
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(url, { signal: AbortSignal.timeout(2000) })
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await delay(500);
  }
  throw Error("Startup timeout");
}
let next,
  started = false,
  stage = "Next build";
const controller = new AbortController();
for (const s of ["SIGTERM", "SIGINT"])
  process.once(s, () => controller.abort());
const check = process.argv.includes("--verify");
try {
  const cli = "node_modules/next/dist/bin/next";
  const nodeEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NEXT_TELEMETRY_DISABLED: "1",
  };
  await run(process.execPath, [cli, "build", "--webpack"], {
    env: nodeEnv,
    timeout: 240000,
  });
  controller.signal.throwIfAborted();
  stage = "Docker Compose";
  console.log("Starting PostgreSQL and FlashBoard in " + project);
  started = true;
  await compose(["up", "-d", "--wait", "--wait-timeout", "150"]);
  stage = "read-only PostgreSQL fixture";
  const sql = (q) =>
    compose(
      [
        "exec",
        "-T",
        "warehouse",
        "psql",
        "-U",
        "postgres",
        "-X",
        "-qAt",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      q,
    );
  await sql(await readFile("orders.sql", "utf8"));
  const rows = await sql(
    "SET ROLE reporter; SELECT tenant,country,SUM(amount) FROM orders GROUP BY tenant,country ORDER BY tenant,country;",
  );
  assert.equal(rows, "acme|GB|1400\nacme|US|2600\nbeta|GB|3800\nbeta|US|5200");
  assert.equal(
    await sql(
      "SELECT has_table_privilege('reporter','orders','INSERT, UPDATE, DELETE, TRUNCATE')",
    ),
    "f",
  );
  stage = "service health";
  await ready(base + "/api/health");
  stage = "dashboard provisioning";
  const { config, authorToken } = await provision(base, env);
  controller.signal.throwIfAborted();
  stage = "Next.js host";
  next = spawn(
    process.execPath,
    [cli, "start", "-H", "127.0.0.1", "-p", env.APP_PORT],
    { env: { ...nodeEnv, ...config, APP_ORIGIN: origin }, stdio: "ignore" },
  );
  await ready(origin);
  console.log(
    "Open " +
      origin +
      " · synthetic accounts only · Ctrl+C removes this sample.",
  );
  stage = "browser verification";
  if (process.argv.includes("--http")) {
    for (const [exe, file] of [
      [process.execPath, "client.mjs"],
      ["python3", "client.py"],
      ["bash", "client.sh"],
    ]) {
      stage = "HTTP example " + file;
      const { stdout } = await run(exe, ["http/" + file], {
        env: { ...nodeEnv, ...config, APP_ORIGIN: origin },
        timeout: 90000,
      });
      console.log(stdout.trim());
    }
  } else if (check) {
    const countReads = async () =>
      Number(
        await sql(
          "SELECT COALESCE(SUM(calls),0) FROM pg_stat_statements WHERE userid = 'reporter'::regrole AND query ILIKE '%orders%' AND query ILIKE '%sum(%';",
        ),
      );
    await (
      await import("./verify.mjs")
    ).verify(origin, config, countReads, [
      env.PG_OWNER,
      env.PG_READER,
      env.BOOTSTRAP,
      env.SIGNING,
      env.ENCRYPTION,
      config.ISSUER,
      authorToken,
    ]);
  } else if (!controller.signal.aborted)
    await Promise.race([once(next, "exit"), once(controller.signal, "abort")]);
} catch (error) {
  if (!controller.signal.aborted) {
    console.error(
      "Failed during",
      stage,
      error.code ?? error.name,
      error.stack?.match(/(?:verify|provision)\.mjs:\d+/)?.[0] ?? "",
      error.status ?? "",
      error.details?.issues?.map?.((i) => i.path) ?? "",
    );
    process.exitCode = 1;
  }
} finally {
  if (next && next.exitCode === null) next.kill("SIGTERM");
  if (started)
    await compose(["down", "-v"]).catch(() => {
      console.error(
        "Clean up this fixture with node run.mjs --cleanup " + project + "",
      );
      process.exitCode = 1;
    });
}
