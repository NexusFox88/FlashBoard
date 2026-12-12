// Linux Docker integration: all containers/volumes created here have random names.
// TEST_DATABASE_URL must refer to an existing isolated read-only fixture.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { createClient } from "../packages/client/dist/index.js";
import { CURRENT_METADATA_VERSION } from "../apps/server/dist/metadata.js";
const image = process.env.TEST_CONTAINER_IMAGE;
if (!image || !process.env.TEST_DATABASE_URL || process.platform !== "linux")
  throw new Error(
    "Linux Docker, TEST_CONTAINER_IMAGE and an isolated TEST_DATABASE_URL are required",
  );
const exec = promisify(execFile);
async function docker(...args) {
  try {
    return (
      await exec("docker", args, { timeout: 45000, maxBuffer: 1024 * 1024 })
    ).stdout.trim();
  } catch {
    throw new Error(
      `Docker ${args[0]} failed; command output withheld to protect configuration`,
    );
  }
}
const name = "flashboard-verify-" + randomBytes(8).toString("hex");
const volume = name + "-data";
const dir = await mkdtemp(join(tmpdir(), name));
const socket = createServer();
await new Promise((r) => socket.listen(0, "127.0.0.1", r));
const port = socket.address().port;
await new Promise((r) => socket.close(r));
const origin = `http://localhost:${port}`;
const baseUrl = `http://127.0.0.1:${port}`;
const admin = randomBytes(32).toString("hex");
await writeFile(
  join(dir, "container.env"),
  `ADMIN_TOKEN=${admin}\nTOKEN_SECRET=${randomBytes(32).toString("hex")}\nCONNECTION_KEY=${randomBytes(32).toString("base64")}\nPORT=${port}\nPUBLIC_APP_URL=${origin}\nEMBED_PARENT_ORIGINS=["https://host.example"]\n`,
  { mode: 0o600 },
);
let created = false,
  volumeCreated = false,
  rotationCreated = false,
  upgradeCreated = false;
async function ready() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if (
        (
          await fetch(baseUrl + "/api/health", {
            signal: AbortSignal.timeout(1000),
          })
        ).ok
      )
        return;
    } catch {}
    if (
      (await docker("inspect", "--format", "{{.State.Running}}", name)) !==
      "true"
    )
      throw new Error("Container exited before readiness");
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Container did not become ready");
}
async function createRuntime(envFile) {
  await docker(
    "create",
    "--name",
    name,
    "--network",
    "host",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/tmp:size=128m,mode=1777",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--env-file",
    envFile,
    image,
  );
}

try {
  await docker("volume", "create", volume);
  volumeCreated = true;
  await createRuntime(join(dir, "container.env"));
  created = true;
  await docker("start", name);
  await ready();
  const config = JSON.parse(
    await docker("inspect", "--format", "{{json .Config}}", name),
  );
  assert.equal(config.User, "node");
  assert.deepEqual(config.Cmd, ["node", "apps/server/dist/index.js"]);
  assert.equal(
    await docker("exec", name, "node", "-e", "console.log(process.getuid())"),
    "1000",
  );
  await docker(
    "exec",
    name,
    "node",
    "--input-type=module",
    "-e",
    `
    import { existsSync, writeFileSync } from 'node:fs';
    for (const p of ['/app/.env','/app/.git','/app/.test-runtime','/app/node_modules/typescript','/app/apps/server/src']) if(existsSync(p)) throw Error('Unexpected build input in runtime');
    try {writeFileSync('/app/unexpected','x'); throw Error('Writable code');} catch(e) {if(e.code!=='EROFS' && e.code!=='EACCES') throw e;}
  `,
  );
  const studio = await fetch(baseUrl);
  assert.equal(
    studio.headers.get("content-security-policy"),
    "frame-ancestors 'none'",
  );
  const framed = await fetch(baseUrl + "/embed/policy-check");
  assert.equal(
    framed.headers.get("content-security-policy"),
    "frame-ancestors https://host.example",
  );
  const html = await studio.text();
  const bundle = html.match(/src="([^"]+\.js)"/);
  assert.ok(bundle);
  assert.equal((await fetch(new URL(bundle[1], baseUrl))).status, 200);
  assert.equal((await fetch(baseUrl + "/.env")).status, 404);
  assert.equal((await fetch(baseUrl + "/api/connections")).status, 401);
  const adminClient = createClient({ baseUrl, token: admin });
  assert.deepEqual(
    (await adminClient.listConnectors()).map((c) => c.id).sort(),
    [
      "clickhouse",
      "doris",
      "duckdb",
      "mariadb",
      "mssql",
      "mysql",
      "postgres",
      "sqlite",
      "starrocks",
      "tidb",
      "trino",
    ],
  );
  const connection = await adminClient.createConnection({
    name: "Container PostgreSQL",
    connectionString: process.env.TEST_DATABASE_URL,
  });
  await adminClient.testConnection(connection.id);
  const dataset = await adminClient.createDataset({
    name: "Sales",
    connectionId: connection.id,
    schema: "public",
    table: "sales",
    columns: ["country", "revenue", "tenant_id"],
  });
  const dashboard = await adminClient.createDashboard({
    title: "Container",
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [
      {
        id: "total",
        title: "Total",
        type: "metric",
        y: "total",
        query: {
          datasetId: dataset.id,
          metrics: [{ field: "revenue", op: "sum", as: "total" }],
        },
      },
    ],
  });
  const session = await adminClient.createEmbed(dashboard.id, {
    allowedOrigins: [origin],
    rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
  });
  const scoped = createClient({
    baseUrl,
    token: session.token,
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Origin", origin);
      return fetch(url, { ...init, headers });
    },
  });
  assert.equal(
    Number((await scoped.queryChart(dashboard.id, "total")).rows[0].total),
    5400,
  );
  assert.equal(
    Number(
      (
        await scoped.queryChart(dashboard.id, "total", [
          { field: "country", op: "eq", value: "US" },
        ])
      ).rows[0].total,
    ),
    3000,
  );
  assert.equal(
    (await fetch(baseUrl + new URL(session.url).pathname)).status,
    200,
  );
  // Load the native Linux dependency and query it through the normal adapter/API.
  await docker(
    "exec",
    name,
    "node",
    "--input-type=module",
    "-e",
    `
    import { DuckDBInstance } from '@duckdb/node-api';
    const db=await DuckDBInstance.create('/tmp/fixture.duckdb'); const c=await db.connect();
    try {await c.run('CREATE TABLE events (amount INTEGER)'); await c.run('INSERT INTO events VALUES (7), (11)');} finally {c.closeSync();db.closeSync();}
  `,
  );
  const duck = await adminClient.createConnection({
    name: "Native Linux DuckDB",
    connectionString: "duckdb:///tmp/fixture.duckdb",
  });
  const duckDataset = await adminClient.createDataset({
    name: "Native",
    connectionId: duck.id,
    schema: "main",
    table: "events",
    columns: ["amount"],
  });
  assert.equal(
    Number(
      (
        await adminClient.query({
          datasetId: duckDataset.id,
          metrics: [{ field: "amount", op: "sum", as: "total" }],
        })
      ).rows[0].total,
    ),
    18,
  );
  await adminClient.deleteDataset(duckDataset.id);
  await adminClient.deleteConnection(duck.id);
  await docker(
    "exec",
    name,
    "node",
    "--input-type=module",
    "-e",
    `
    import Database from 'better-sqlite3';
    const db=new Database('/tmp/fixture.sqlite'); db.exec('CREATE TABLE events (amount INTEGER); INSERT INTO events VALUES (7),(11)');db.close();
  `,
  );
  const sqlite = await adminClient.createConnection({
    name: "Native Linux SQLite",
    connectionString: "sqlite:///tmp/fixture.sqlite",
  });
  const sqliteDataset = await adminClient.createDataset({
    name: "Native",
    connectionId: sqlite.id,
    schema: "main",
    table: "events",
    columns: ["amount"],
  });
  assert.equal(
    Number(
      (
        await adminClient.query({
          datasetId: sqliteDataset.id,
          metrics: [{ field: "amount", op: "sum", as: "total" }],
        })
      ).rows[0].total,
    ),
    18,
  );
  await adminClient.deleteDataset(sqliteDataset.id);
  await adminClient.deleteConnection(sqlite.id);
  await docker("stop", "--time", "20", name);
  assert.equal(
    await docker("inspect", "--format", "{{.State.ExitCode}}", name),
    "0",
  );
  await docker("start", name);
  await ready();
  assert.equal((await adminClient.getDashboard(dashboard.id)).id, dashboard.id);
  assert.equal(
    Number((await scoped.queryChart(dashboard.id, "total")).rows[0].total),
    5400,
  );
  await docker("stop", "--time", "20", name);
  const envText = await readFile(join(dir, "container.env"), "utf8");
  await docker(
    "create",
    "--name",
    name + "-upgrade",
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--env-file",
    join(dir, "container.env"),
    image,
    "node",
    "--input-type=module",
    "-e",
    `
      import {spawnSync} from 'node:child_process';
      function invoke(args) {
        const r=spawnSync(process.execPath,['scripts/metadata.mjs',...args],{encoding:'utf8'});
        if(r.status!==0) throw Error('Metadata maintenance failed');
        return JSON.parse(r.stdout);
      }
      const before=invoke(['inspect','/data','--verify-key']);
      const upgraded=invoke(['upgrade','/data','/data/upgraded']);
      const after=invoke(['inspect','/data','--verify-key']);
      if(before.sourceSha256!==after.sourceSha256) throw Error('Source was changed');
      console.log(JSON.stringify(upgraded));
    `,
  );
  upgradeCreated = true;
  const upgraded = JSON.parse(
    await docker("start", "--attach", name + "-upgrade"),
  );
  assert.equal(upgraded.upgradedCopyCreated, true);
  assert.equal(upgraded.credentialsVerified, true);
  assert.equal(upgraded.targetVersion, CURRENT_METADATA_VERSION);
  await writeFile(
    join(dir, "upgraded.env"),
    envText + "DATA_DIR=/data/upgraded\n",
    { mode: 0o600 },
  );
  await docker("rm", name);
  created = false;
  await createRuntime(join(dir, "upgraded.env"));
  created = true;
  await docker("start", name);
  await ready();
  assert.equal(
    (await adminClient.getDashboard(dashboard.id)).updatedAt,
    dashboard.updatedAt,
  );
  assert.equal(
    Number((await scoped.queryChart(dashboard.id, "total")).rows[0].total),
    5400,
  );
  await docker("stop", "--time", "20", name);
  const rotatedKey = randomBytes(32).toString("base64");
  await writeFile(
    join(dir, "rotation.env"),
    envText + `NEW_CONNECTION_KEY=${rotatedKey}\n`,
    { mode: 0o600 },
  );
  await docker(
    "create",
    "--name",
    name + "-rotation",
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--env-file",
    join(dir, "rotation.env"),
    image,
    "node",
    "scripts/rotate-connection-key.mjs",
    "/data",
    "/data/rotated",
  );
  rotationCreated = true;
  const rotation = JSON.parse(
    await docker("start", "--attach", name + "-rotation"),
  );
  assert.equal(rotation.rotated, true);
  assert.equal(rotation.connections, 1);
  await writeFile(
    join(dir, "rotated.env"),
    envText.replace(/^CONNECTION_KEY=.*$/m, `CONNECTION_KEY=${rotatedKey}`) +
      "DATA_DIR=/data/rotated\n",
    { mode: 0o600 },
  );
  await docker("rm", name);
  created = false;
  await createRuntime(join(dir, "rotated.env"));
  created = true;
  await docker("start", name);
  await ready();
  assert.equal(
    (await adminClient.getDashboard(dashboard.id)).updatedAt,
    dashboard.updatedAt,
  );
  assert.equal(
    Number((await scoped.queryChart(dashboard.id, "total")).rows[0].total),
    5400,
  );
  console.log(
    JSON.stringify({
      passed: true,
      checks: [
        "non-root read-only runtime",
        "no source/config/dev dependencies in runtime",
        "built frontend and embed routes with parent framing policy",
        "unauthorized API denied",
        "all ten adapters discovered",
        "real PostgreSQL scoped queries 5400/3000",
        "native Linux DuckDB query",
        "native Linux SQLite isolated-process query",
        "graceful shutdown and persisted restart with existing session",
        "offline metadata inspection/copy upgrade preserves original scoped session",
        "offline key rotation and original scoped session after directory/key cutover",
      ],
    }),
  );
} finally {
  if (upgradeCreated)
    await docker("rm", "--force", name + "-upgrade").catch(() => {});
  try {
    try {
      if (created) await docker("rm", "--force", name);
    } finally {
      if (rotationCreated) await docker("rm", "--force", name + "-rotation");
    }
  } finally {
    try {
      if (volumeCreated) await docker("volume", "rm", volume);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
