// Local wiring check only. The child sending requests receives viewer grants only.
import { createServer } from "../apps/server/dist/index.js";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
const script = fileURLToPath(new URL("./embedded-load.mjs", import.meta.url));
const secret = () => randomBytes(32).toString("hex");
const mode = process.argv[3] ?? "smoke";
if (!["smoke", "rehearse"].includes(mode))
  throw new Error("Local checks cannot measure an official trial");
const prefix = process.argv[2],
  db = process.env.TEST_DATABASE_URL;
if (!db || !prefix)
  throw new Error(
    "Use a disposable TEST_DATABASE_URL and a fresh report prefix.",
  );
const dir = await mkdtemp(join(tmpdir(), "fb-load-"));
const adminToken = secret();
let server;
try {
  server = await createServer({
    dataDir: join(dir, "state"),
    adminToken,
    tokenSecret: secret(),
    connectionKey: randomBytes(32).toString("base64"),
    queryConcurrency: 8,
    queryIdentityConcurrency: 4,
    queryQueueLimit: 32,
    queryIdentityQueueLimit: 16,
    queryRequestsPerMinute: 120,
    port: 0,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const file = join(dir, "viewers.json");
  for (const cmd of ["prepare", mode]) {
    const child = spawn(
      process.execPath,
      [
        script,
        cmd,
        file,
        ...(cmd === mode ? [prefix, ...process.argv.slice(4)] : []),
      ],
      {
        env: {
          PATH: process.env.PATH,
          ...(cmd === "prepare"
            ? {
                ADMIN_TOKEN: adminToken,
                TEST_DATABASE_URL: db,
                FLASHBOARD_URL: baseUrl,
              }
            : {}),
        },
        stdio: "inherit",
      },
    );
    const [code] = await once(child, "exit");
    if (code !== 0) {
      process.exitCode = code ?? 2;
      break;
    }
  }
} finally {
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  await rm(dir, { recursive: true, force: true });
}
