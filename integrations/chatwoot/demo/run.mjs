import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
const secret = () => randomBytes(32).toString("hex");
const used = new Set();
async function port() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const n = socket.address().port;
  socket.close();
  await once(socket, "close");
  if (used.has(n)) return port();
  used.add(n);
  return n;
}
async function ready(url, signal) {
  for (let i = 0; i < 120; i++) {
    signal?.throwIfAborted();
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(2500) })).ok) return;
    } catch {}
    await wait(1000);
  }
  throw Error("Service not ready");
}
export function fixture(account, customers, reader) {
  const a = customers[0].contact,
    b = customers[1].contact;
  for (const n of [a, b, account])
    if (!Number.isSafeInteger(n) || n <= 0) throw Error("Invalid fixture");
  if (!/^[a-f0-9]{64}$/.test(reader)) throw Error("Invalid password");
  return `
 CREATE ROLE reporter LOGIN PASSWORD '${reader}';
 ALTER ROLE reporter SET default_transaction_read_only=on;
 CREATE TABLE public.chatwoot_orders (
 account_id text NOT NULL, contact_id text NOT NULL, order_ref text NOT NULL,
 ordered_on date NOT NULL, order_status text NOT NULL, total_usd numeric(12,2) NOT NULL,
 PRIMARY KEY (account_id,order_ref));
 INSERT INTO public.chatwoot_orders VALUES
 ('${account}','${a}','JUN-101','2026-01-03','paid',120),
 ('${account}','${a}','JUN-102','2026-01-11','pending',40),
 ('${account}','${b}','JUN-201','2026-01-13','paid',315),
 ('${account + 1}','${a}','OTHER-901','2026-01-14','paid',9900);
 GRANT SELECT ON public.chatwoot_orders TO reporter;`;
}
export async function demo(check, signal) {
  const project = "cw-orders-" + secret().slice(0, 12);
  const dir = mkdtempSync(join(tmpdir(), "cw-orders-"));
  const password = secret().slice(0, 20) + "Zp1!";
  const cfg = {
    CW_PORT: await port(),
    APP_PORT: await port(),
    BI_PORT: await port(),
    CW_DB_PASSWORD: secret(),
    CW_SECRET: secret() + secret(),
    BOOTSTRAP: secret(),
    SIGNING: secret(),
    ENCRYPTION: randomBytes(32).toString("base64"),
  };
  const env = {
    ...process.env,
    ...cfg,
    DEMO_PASSWORD: password,
    CHATWOOT_REPORT_DIR: dir,
  };
  const base = (n) => "http://127.0.0.1:" + n;
  const chat = base(cfg.CW_PORT),
    app = base(cfg.APP_PORT),
    bi = base(cfg.BI_PORT);
  const file = (name) => fileURLToPath(new URL(name, import.meta.url));
  let stage = "Docker Compose",
    server,
    started = false;
  function run(binary, args, input) {
    const r = spawnSync(binary, args, {
      env,
      cwd: dir,
      input,
      timeout: 600000,
      encoding: "utf8",
      maxBuffer: 32 * 1024 ** 2,
    });
    if (r.status !== 0) {
      const detail = (r.stderr + "\n" + r.stdout).match(
        /(?:[A-Za-z:]+(?:Error|Exception|Invalid)|denied|unauthorized|toomanyrequests|not found|unavailable|refused|timeout|manifest unknown|invalid reference format|no matching manifest)/gi,
      );
      throw Object.assign(Error("Command failed"), {
        publicMessage:
          stage +
          " failed (" +
          (r.error?.code || r.status) +
          ") " +
          (detail?.slice(-6).join(" ") || ""),
      });
    }
    return r.stdout.trim();
  }
  function compose(args, input) {
    return run(
      "docker",
      [
        "compose",
        "--env-file",
        file("empty.env"),
        "-p",
        project,
        "-f",
        file("compose.yaml"),
        ...args,
      ],
      input,
    );
  }
  const cli = (action) => run(process.execPath, [file("../cli.mjs"), action]);
  try {
    console.log("Starting disposable Docker project", project);
    compose(["version"]);
    started = true;
    stage = "Pull public images";
    compose(["pull"]);
    stage = "Start PostgreSQL and Redis";
    compose(["up", "-d", "--wait", "db", "redis"]);
    stage = "Initialize Chatwoot";
    console.log(stage);
    compose([
      "run",
      "--rm",
      "-T",
      "rails",
      "bundle",
      "exec",
      "rails",
      "db:chatwoot_prepare",
    ]);
    stage = "Create local conversations";
    const out = compose(
      [
        "run",
        "--rm",
        "-T",
        "-e",
        "DEMO_PASSWORD",
        "rails",
        "bundle",
        "exec",
        "rails",
        "runner",
        "-",
      ],
      readFileSync(file("seed.rb")),
    );
    const result = JSON.parse(out.split("CW_RESULT=").at(-1).split("\n")[0]);
    const { account, agent, email, token, customers } = result;
    const reader = secret();
    stage = "Create order database";
    compose(
      [
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      fixture(account, customers, reader),
    );
    stage = "Start Chatwoot and FlashBoard";
    console.log(stage);
    compose(["up", "-d", "rails", "reports"]);
    await Promise.all([
      ready(chat + "/app/login", signal),
      ready(bi + "/api/health", signal),
    ]);
    stage = "Install order analytics";
    Object.assign(env, {
      APP_ORIGIN: app,
      CHATWOOT_ORIGIN: chat,
      CHATWOOT_ACCOUNT_ID: account,
      FLASHBOARD_URL: bi,
      ADMIN_TOKEN: cfg.BOOTSTRAP,
      DATABASE_URL: "postgresql://reporter:" + reader + "@db:5432/postgres",
    });
    cli("install");
    delete env.ADMIN_TOKEN;
    delete env.DATABASE_URL;
    env.CHATWOOT_ADMIN_TOKEN = result.admin;
    stage = "Register Dashboard App";
    cli("register");
    const c = JSON.parse(readFileSync(join(dir, "config.json")));
    stage = "Serve the Dashboard App";
    server = spawn(process.execPath, [file("../cli.mjs"), "serve"], {
      cwd: dir,
      env: { CHATWOOT_REPORT_DIR: dir, PORT: String(cfg.APP_PORT) },
      stdio: "ignore",
    });
    await ready(app + "/", signal);
    stage = "Open conversations";
    const links = customers.map(
      (record) =>
        chat + "/app/accounts/" + account + "/conversations/" + record.id,
    );
    env.CHATWOOT_AGENT_TOKEN = token;
    await check({
      chat,
      app,
      bi,
      account,
      agent,
      email,
      password,
      links,
      customers,
      board: c.board,
      newCode: () => cli("pair"),
      cli,
    });
  } catch (e) {
    if (!e.publicMessage) e.publicMessage = stage + " failed";
    throw e;
  } finally {
    if (server && server.exitCode === null && !server.signalCode) {
      const done = once(server, "exit");
      server.kill();
      await done;
    }
    try {
      if (started) {
        stage = "Remove Docker project " + project;
        compose(["down", "-v", "--remove-orphans"]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
