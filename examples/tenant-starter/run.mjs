import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { Pool } from "pg";
import { makeHost } from "./host.mjs";
import { seed, provision } from "./setup.mjs";

const run = promisify(execFile);
const verify = process.argv.includes("--verify");
const runtime = process.argv.indexOf("--runtime");
const secret = () => randomBytes(32).toString("hex");
const id = "fb-tenant-" + secret().slice(0, 12);
const ports = new Set();
async function port() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const n = server.address().port;
  server.close();
  await once(server, "close");
  if (ports.has(n)) return port();
  ports.add(n);
  return n;
}
const cfg = {
  PG_PORT: await port(),
  APP_PORT: await port(),
  BI_PORT: await port(),
  PG_OWNER: secret(),
  BOOTSTRAP: secret(),
  SIGNING: secret(),
  ENCRYPTION: randomBytes(32).toString("base64"),
};
const database = {
  user: "postgres",
  host: "127.0.0.1",
  database: "postgres",
  port: cfg.PG_PORT,
  password: cfg.PG_OWNER,
};
const origin = "http://localhost:" + cfg.APP_PORT;
const service = "http://127.0.0.1:" + cfg.BI_PORT;
const dispose = [];
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => stop.abort());
function compose(args, project = id) {
  return run(
    "docker",
    ["compose", "-p", project, "-f", "compose.yaml", ...args],
    {
      env: { ...process.env, ...cfg },
      timeout: 300000,
      maxBuffer: 4 * 1024 ** 2,
    },
  );
}
async function passwords() {
  if (verify) return { alex: secret(), sam: secret() };
  if (!process.stdin.isTTY) throw Error("Interactive terminal required");
  const rl = createInterface({
    input: process.stdin,
    terminal: true,
    output: new Writable({
      write(_data, _enc, cb) {
        cb();
      },
    }),
  });
  rl.on("SIGINT", () => stop.abort());
  const result = {};
  try {
    for (const name of ["alex", "sam"]) {
      while (!stop.signal.aborted) {
        process.stdout.write(
          "New local password for " + name + " (12–128 characters, hidden): ",
        );
        const value = await rl.question("", { signal: stop.signal });
        process.stdout.write("\n");
        if (
          value.trim().length >= 12 &&
          value.length <= 128 &&
          value !== result.alex
        ) {
          result[name] = value;
          break;
        }
        console.log("Choose a different password of the stated length.");
      }
    }
    return result;
  } finally {
    rl.close();
  }
}
function listen(server, port) {
  server.listen(port, "127.0.0.1");
  dispose.push(async () => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  });
  return once(server, "listening");
}

// Optional operator path for a trusted, unpacked 0.8.1 runtime on this platform.
async function native(dir) {
  const metadata = JSON.parse(
    await readFile(join(dir, "apps/server/package.json"), "utf8"),
  );
  if (metadata.version !== "0.8.1") throw Error("Unexpected version");
  const root = await mkdtemp(join(tmpdir(), "tenant-app-"));
  const pg = join(root, "pg");
  const pw = join(root, "passfile");
  dispose.push(() => rm(root, { recursive: true, force: true }));
  await writeFile(pw, cfg.PG_OWNER + "\n", { mode: 0o600 });
  await run("initdb", [
    "-D",
    pg,
    "--no-locale",
    "-E",
    "UTF8",
    "-A",
    "scram-sha-256",
    "-U",
    "postgres",
    "--pwfile",
    pw,
  ]);
  await rm(pw);
  await run("pg_ctl", [
    "-D",
    pg,
    "-o",
    "-h 127.0.0.1 -p " + cfg.PG_PORT + " -c unix_socket_directories=",
    "-l",
    join(root, "pg.log"),
    "start",
  ]);
  dispose.push(() => run("pg_ctl", ["-D", pg, "-m", "fast", "stop"]));
  const fromRuntime = (name) =>
    import(pathToFileURL(join(dir, "apps/server/dist", name)));
  const { createServer } = await fromRuntime("index.js");
  const { loadConfig } = await fromRuntime("config.js");
  const server = await createServer(
    loadConfig({
      adminToken: cfg.BOOTSTRAP,
      tokenSecret: cfg.SIGNING,
      connectionKey: cfg.ENCRYPTION,
      dataDir: join(root, "metadata"),
      publicAppUrl: service,
      staticDir: join(dir, "apps/playground/dist"),
      embedParentOrigins: [origin],
      port: cfg.BI_PORT,
      metadataBackend: "json",
    }),
  );
  await listen(server, cfg.BI_PORT);
}
async function start() {
  if (process.argv[2] === "--cleanup") {
    const project = process.argv[3];
    if (!/^fb-tenant-[a-f0-9]{12}$/.test(project)) throw Error();
    await compose(["down", "-v"], project);
    return;
  }
  const credentials = await passwords();
  if (verify) {
    stage = "Chromium installation";
    const { chromium } = await import("playwright");
    try {
      await access(chromium.executablePath());
    } catch {
      await run(
        process.execPath,
        ["node_modules/playwright/cli.js", "install", "chromium"],
        { timeout: 300000 },
      );
    }
  }
  stop.signal.throwIfAborted();
  stage = "PostgreSQL and FlashBoard startup";
  if (runtime !== -1) await native(resolve(process.argv[runtime + 1]));
  else {
    console.log("Starting isolated project " + id);
    dispose.push(() => compose(["down", "-v"]));
    await compose(["up", "-d", "--wait", "--wait-timeout", "180"]);
  }
  stop.signal.throwIfAborted();
  stage = "Database and dashboard setup";
  const { portal, reporter } = await seed(database, credentials);
  const location =
    runtime === -1 ? "warehouse:5432" : "127.0.0.1:" + cfg.PG_PORT;
  const board = await provision(
    service,
    cfg.BOOTSTRAP,
    "postgresql://reporter:" + reporter + "@" + location + "/postgres",
  );
  const db = new Pool({
    ...database,
    user: "portal",
    password: portal,
    max: 6,
  });
  dispose.push(() => db.end());
  await listen(await makeHost(origin, db, board), cfg.APP_PORT);
  stop.signal.throwIfAborted();
  if (verify) {
    stage = "Browser checks";
    const { verify: check } = await import("./verify.mjs");
    await check(
      origin,
      board,
      credentials,
      [
        cfg.PG_OWNER,
        cfg.BOOTSTRAP,
        cfg.SIGNING,
        cfg.ENCRYPTION,
        portal,
        reporter,
        board.token,
      ],
      db,
    );
    return;
  }
  console.log(
    "Open " +
      origin +
      " as Alex. Use a private window for Sam. Press Ctrl+C to clean up.",
  );
  await once(stop.signal, "abort");
}
let stage = "Password setup";
try {
  await start();
} catch (error) {
  if (!stop.signal.aborted) {
    console.error(
      stage + " failed. See README.md for requirements and recovery.",
    );
    process.exitCode = 1;
  }
} finally {
  for (const close of dispose.reverse()) {
    try {
      await close();
    } catch {
      console.error(
        "Cleanup interrupted. " +
          (runtime === -1
            ? "Run npm start -- --cleanup " + id
            : "Check your temporary PostgreSQL process."),
      );
      process.exitCode = 1;
    }
  }
}
