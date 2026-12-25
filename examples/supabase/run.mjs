import { supabase } from "./supabase.mjs";
import { randomBytes, createHmac } from "node:crypto";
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
const ports = new Set();
while (ports.size < 4) ports.add(await port());
const [APP_PORT, BI_PORT, AUTH_PORT, REST_PORT] = [...ports];
const env = {
  ...process.env,
  PG_OWNER: secret(),
  PG_READER: secret(),
  BOOTSTRAP: secret(),
  SIGNING: secret(),
  ENCRYPTION: randomBytes(32).toString("base64"),
  BI_PORT,
  APP_PORT,
  AUTH_PORT,
  REST_PORT,
  JWT_SECRET: secret(),
};

const base = "http://127.0.0.1:" + env.BI_PORT;
const origin = "http://127.0.0.1:" + env.APP_PORT;
const project = "fb-sales-" + secret().slice(0, 10);
if (process.argv[2] === "--cleanup") {
  const id = process.argv[3];
  if (!/^fb-sales-[0-9a-f]{10}$/.test(id))
    throw Error("Expected a printed fb-sales project ID");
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
    { env, timeout: 900000, maxBuffer: 8 * 1024 * 1024 },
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
  await compose([
    "up",
    "-d",
    "--wait",
    "--wait-timeout",
    "180",
    "warehouse",
    "bi",
  ]);
  stage = "read-only PostgreSQL fixture";
  const sql = (q) =>
    compose(
      [
        "exec",
        "-T",
        "warehouse",
        "psql",
        "-U",
        "supabase_admin",
        "-d",
        "postgres",
        "-X",
        "-qAt",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      q,
    );
  await sql(String.raw`\getenv password POSTGRES_PASSWORD
ALTER ROLE supabase_auth_admin PASSWORD :'password';
ALTER ROLE authenticator PASSWORD :'password';`);
  await sql(await readFile("orders.sql", "utf8"));
  assert.equal(
    await sql(
      "SET ROLE reporter; SELECT tenant,SUM(amount) FROM orders GROUP BY tenant ORDER BY tenant;",
    ),
    "acme|4000\nbeta|9000",
  );
  assert.equal(
    await sql(
      "SELECT has_table_privilege('reporter','orders','INSERT,UPDATE,DELETE') OR has_table_privilege('reporter','memberships','SELECT')",
    ),
    "f",
  );
  stage = "Supabase Auth and Data API";
  await compose(["up", "-d", "auth", "rest"]);
  // Sign only the two local gateway roles with this run's disposable key.
  function jwt(role) {
    const part = (value) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const payload =
      part({ alg: "HS256", typ: "JWT" }) +
      "." +
      part({
        role,
        iss: "supabase",
        exp: Math.floor(Date.now() / 1000) + 3600,
      });
    return (
      payload +
      "." +
      createHmac("sha256", env.JWT_SECRET).update(payload).digest("base64url")
    );
  }
  const auth = {
    LOCAL_AUTH: "http://127.0.0.1:" + AUTH_PORT,
    LOCAL_REST: "http://127.0.0.1:" + REST_PORT,
    SUPABASE_PUBLISHABLE_KEY: jwt("anon"),
  };
  await ready(auth.LOCAL_AUTH + "/health");
  await ready(auth.LOCAL_REST + "/");
  const admin = supabase(null, {
    ...auth,
    SUPABASE_PUBLISHABLE_KEY: jwt("service_role"),
  });
  for (const [account, tenant] of [
    ["ada", "acme"],
    ["ben", "beta"],
    ["cam", null],
  ]) {
    stage = "Local Supabase fixture " + account;
    const email = account + "@example.invalid";
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: "sample-only",
      email_confirm: true,
    });
    if (error) throw error;
    assert.match(data.user.id, /^[0-9a-f-]{36}$/);
    if (tenant)
      await sql(
        "INSERT INTO memberships VALUES ('" +
          data.user.id +
          "','" +
          tenant +
          "')",
      );
    const login = await supabase(null, auth).auth.signInWithPassword({
      email,
      password: "sample-only",
    });
    if (login.error) throw login.error;
    const rows = await supabase(login.data.session.access_token, auth)
      .from("orders")
      .select("tenant,amount");
    if (rows.error) throw rows.error;
    assert.ok(rows.data.every((row) => row.tenant === tenant));
    assert.equal(
      rows.data.reduce((sum, row) => sum + row.amount, 0),
      tenant === "acme" ? 4000 : tenant === "beta" ? 9000 : 0,
    );
  }
  console.log("Supabase RLS verified for Acme, Beta and an unassigned user.");
  stage = "service health";
  await ready(base + "/api/health");
  stage = "dashboard provisioning";
  const config = await provision(base, env);
  controller.signal.throwIfAborted();
  stage = "Next.js host";
  next = spawn(
    process.execPath,
    [cli, "start", "-H", "127.0.0.1", "-p", env.APP_PORT],
    {
      env: { ...nodeEnv, ...auth, ...config, APP_ORIGIN: origin },
      stdio: "ignore",
    },
  );
  await ready(origin);
  console.log(
    "Open " +
      origin +
      " · synthetic accounts only · Ctrl+C removes this sample.",
  );
  stage = "browser verification";
  if (check) await (await import("./verify.mjs")).verify(origin, config, sql);
  else if (!controller.signal.aborted)
    await Promise.race([once(next, "exit"), once(controller.signal, "abort")]);
} catch (error) {
  if (!controller.signal.aborted) {
    console.error(
      "Failed during",
      stage,
      error.code ?? error.name,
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
