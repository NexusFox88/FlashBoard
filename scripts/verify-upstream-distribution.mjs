import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { createServer as netServer } from "node:net";
import { createServer } from "../apps/server/dist/index.js";
import { verifyRelease } from "./release-manifest.mjs";

const python = process.env.CONNECTOR_PYTHON;
const credential = process.env.TEST_DATABASE_URL;
if (!python || !credential)
  throw new Error("Set CONNECTOR_PYTHON and dedicated TEST_DATABASE_URL");
const root = resolve(".");
const release = await verifyRelease(join(root, "release"));
const directory = await mkdtemp(
  join(tmpdir(), "flashboard-upstream-distribution-"),
);
const admin = randomBytes(32).toString("hex");
let server, host, hostClosed;
function run(command, args, env = {}) {
  return new Promise((resolve, reject) => {
    const processChild = spawn(command, args, {
      cwd: directory,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    processChild.stdout.on("data", (chunk) => {
      output += chunk;
    });
    processChild.stderr.resume();
    const timer = setTimeout(() => processChild.kill("SIGKILL"), 120000);
    processChild.on("error", () => {
      clearTimeout(timer);
      reject(new Error("Command startup failed"));
    });
    processChild.on("close", (code) => {
      clearTimeout(timer);
      code === 0
        ? resolve(output)
        : reject(new Error("Command failed; output withheld"));
    });
  });
}
try {
  server = await createServer({
    adminToken: admin,
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    dataDir: join(directory, "state"),
    publicAppUrl: "http://localhost:4173",
    staticDir: join(root, "apps/playground/dist"),
    port: 0,
    upstream: { python, schemas: ["public"], timeoutMs: 30000 },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  await run("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    ...release.packages.map((item) => join(root, "release", item.filename)),
  ]);
  const environment = {
    FLASHBOARD_URL: base,
    FLASHBOARD_ADMIN_TOKEN: admin,
    FLASHBOARD_CONNECTION_STRING: credential,
    FLASHBOARD_TOKEN: "",
    FLASHBOARD_ORIGIN: "",
  };
  const cli = async (args, extra = {}) =>
    JSON.parse(
      await run(
        process.execPath,
        [
          join(directory, "node_modules/@flashboard/cli/dist/index.js"),
          ...args,
        ],
        { ...environment, ...extra },
      ),
    );
  const input = async (name, value) => {
    const path = join(directory, name + ".json");
    await writeFile(path, JSON.stringify(value), { mode: 0o600 });
    return path;
  };
  await cli(["init", "host"]);
  const connected = await cli(["connect", "Upstream release verification"]);
  assert.ok(connected.catalog.tables.some((table) => table.name === "sales"));
  const discovered = await cli(["connectors"]);
  const selected = await cli([
    "connections",
    "connector",
    connected.connection.id,
  ]);
  assert.equal(selected.id, "upstream-postgresql");
  assert.ok(selected.schemes.includes("postgresql+psycopg2"));
  assert.equal(selected.upstream.verification, "not-certified");
  assert.ok(discovered.some((item) => item.id === selected.id));
  assert.ok(!JSON.stringify(discovered).includes(credential));
  const dataset = await cli([
    "datasets",
    "create",
    await input("dataset", {
      name: "Sales",
      connectionId: connected.connection.id,
      schema: "public",
      table: "sales",
      columns: ["tenant_id", "country", "revenue"],
    }),
  ]);
  const query = {
    datasetId: dataset.id,
    metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
  };
  const definition = {
    title: "Upstream installed CLI",
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [{ id: "total", title: "Revenue", type: "metric", query }],
  };
  const dashboardFile = await input("dashboard", definition);
  assert.equal(
    (await cli(["dashboard", "check", dashboardFile])).databaseExecuted,
    false,
  );
  const dashboard = await cli(["dashboard", "create", dashboardFile]);
  const session = await cli([
    "embed",
    dashboard.id,
    await input("policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    }),
  ]);
  const scoped = {
    FLASHBOARD_TOKEN: session.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  assert.equal(
    (await cli(["chart", "query", dashboard.id, "total"], scoped)).rows[0]
      .revenue,
    "5400.00",
  );
  assert.equal(
    (
      await cli(
        [
          "chart",
          "query",
          dashboard.id,
          "total",
          await input("filters", [{ field: "country", op: "eq", value: "CN" }]),
        ],
        scoped,
      )
    ).rows[0].revenue,
    "2400.00",
  );
  const csv = join(directory, "scoped.csv");
  await cli(["chart", "export", dashboard.id, "total", csv], scoped);
  assert.equal(await readFile(csv, "utf8"), '"revenue"\r\n"5400.00"\r\n');
  const probe = netServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  await writeFile(
    join(directory, "host/.env"),
    `FLASHBOARD_URL=${base}\nFLASHBOARD_IFRAME_ORIGIN=http://localhost:4173\nFLASHBOARD_ADMIN_TOKEN=${admin}\nFLASHBOARD_DASHBOARD_ID=${dashboard.id}\nFLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"alpha"}]\nHOST_ORIGIN=${origin}\nPORT=${port}\n`,
    { mode: 0o600 },
  );
  host = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
    cwd: join(directory, "host"),
    env: { PATH: process.env.PATH },
    stdio: ["ignore", "pipe", "pipe"],
  });
  hostClosed = once(host, "close");
  host.stderr.resume();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Generated host startup timeout")),
      10000,
    );
    host.stdout.once("data", () => {
      clearTimeout(timer);
      resolve();
    });
    host.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("Generated host exited"));
    });
  });
  const html = await (await fetch(origin)).text();
  assert.ok(html.includes("iframe") && !html.includes(admin));
  const response = await fetch(origin + "/api/session", {
    method: "POST",
    headers: { Origin: origin },
  });
  assert.equal(response.status, 200);
  const signed = await response.json();
  assert.ok(signed.url.includes("/embed/" + dashboard.id));
  assert.ok(!JSON.stringify(signed).includes(admin));
  const token = new URLSearchParams(new URL(signed.url).hash.slice(1)).get(
    "token",
  );
  const scopedResponse = await fetch(
    `${base}/api/dashboards/${dashboard.id}/charts/total/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "http://localhost:4173",
        "Content-Type": "application/json",
      },
      body: "{}",
    },
  );
  assert.equal(scopedResponse.status, 200);
  assert.equal((await scopedResponse.json()).rows[0].revenue, "5400.00");
  console.log(
    JSON.stringify({
      passed: [
        "installed CLI connection and catalog",
        "dataset and dashboard preflight/create",
        "scoped query and viewer filtering",
        "scoped CSV export",
        "generated host iframe markup",
        "generated host signed session and real upstream query",
      ],
      browserVerified: false,
    }),
  );
} finally {
  if (host) {
    host.kill("SIGTERM");
    const timer = setTimeout(() => host.kill("SIGKILL"), 5000);
    await hostClosed;
    clearTimeout(timer);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
