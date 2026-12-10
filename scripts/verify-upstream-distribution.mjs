import { connectorFixture } from "../apps/connectors/test-fixtures.mjs";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { createServer as netServer } from "node:net";
import { createServer } from "../apps/server/dist/index.js";
import { verifyRelease } from "./release-manifest.mjs";

const python = process.env.CONNECTOR_PYTHON;
const fixture = connectorFixture();
const credential = fixture.credential;
if (!python || !credential)
  throw new Error(
    "Set CONNECTOR_PYTHON and the selected dedicated fixture URL",
  );
const root = resolve(".");
if (process.argv.length > 3)
  throw new Error("Expected zero or one release directory argument");
const releaseDirectory = resolve(process.argv[2] ?? "release");
const release = await verifyRelease(releaseDirectory);
const directory = await mkdtemp(
  join(tmpdir(), "flashboard-upstream-distribution-"),
);
const admin = randomBytes(32).toString("hex");
let server, host, hostClosed, browser;
const verifyBrowser = process.env.VERIFY_CONNECTOR_BROWSER === "1";
async function freePort() {
  const probe = netServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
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
  const received = join(directory, "received-release");
  await cp(releaseDirectory, received, { recursive: true });
  const receivedManifest = JSON.parse(
    await run(process.execPath, [
      join(received, "verify-release.mjs"),
      received,
    ]),
  );
  assert.equal(receivedManifest.verified, true);
  assert.deepEqual(receivedManifest.packages, release.packages);
  assert.equal(
    await readFile(join(received, "README.md"), "utf8"),
    await readFile(join(root, "docs/PACKAGE_INSTALL.md"), "utf8"),
  );
  const apiPort = await freePort();
  const iframeOrigin = `http://127.0.0.1:${apiPort}`;
  server = await createServer({
    adminToken: admin,
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    dataDir: join(directory, "state"),
    publicAppUrl: iframeOrigin,
    staticDir: join(root, "apps/playground/dist"),
    port: apiPort,
    upstream: { python, schemas: [fixture.schema], timeoutMs: 30000 },
  });
  await new Promise((resolve) => server.listen(apiPort, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  await run("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    ...receivedManifest.packages.map((item) => join(received, item.filename)),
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
          join(directory, "node_modules/@flash_board/cli/dist/index.js"),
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
  const diagnosed = await cli(["doctor"]);
  assert.equal(diagnosed.ok, true);
  assert.equal(diagnosed.writesPerformed, false);
  assert.equal(diagnosed.databaseExecuted, false);
  assert.deepEqual(
    diagnosed.checks.map((check) => check.stage),
    ["health", "connectors", "schemas"],
  );
  const installedVersion = await cli(["version"]);
  assert.equal(installedVersion.name, "@flash_board/cli");
  assert.equal(installedVersion.version, receivedManifest.version);
  const initialized = await cli(["init", "host"]);
  assert.equal(initialized.authoring, "authoring/README.md");
  assert.equal(initialized.integrations.localStarter.authentication, "none");
  assert.equal(
    initialized.integrations.existingApplication.backend,
    "authenticated-session.mjs",
  );
  assert.deepEqual(initialized.integrations.existingApplication.requires, [
    "verified-login",
    "dashboard-permissions",
    "server-derived-row-policy",
  ]);
  assert.equal(
    initialized.integrations.existingApplication.notifications,
    "embed-events.mjs",
  );
  assert.equal(
    await readFile(join(directory, "host/embed-events.mjs"), "utf8"),
    await readFile(
      join(root, "packages/cli/templates/embed-events.mjs"),
      "utf8",
    ),
  );
  assert.equal(initialized.license, "LICENSE");
  assert.equal(
    await readFile(join(directory, "host/LICENSE"), "utf8"),
    await readFile(join(root, "packages/cli/LICENSE"), "utf8"),
  );
  assert.equal(
    await readFile(join(directory, "host/authenticated-session.mjs"), "utf8"),
    await readFile(
      join(root, "packages/cli/templates/authenticated-session.mjs"),
      "utf8",
    ),
  );
  for (const name of ["dataset", "query", "dashboard", "policy"]) {
    const generated = await readFile(
      join(directory, "host/authoring", name + ".json"),
      "utf8",
    );
    assert.equal(
      generated,
      await readFile(join(root, "examples/workflow", name + ".json"), "utf8"),
    );
  }
  await cli([
    "dashboard",
    "validate",
    join(directory, "host/authoring/dashboard.json"),
  ]);
  const connected = await cli(["connect", "Upstream release verification"]);
  assert.ok(
    connected.catalog.tables.some((table) => table.name === fixture.table),
  );
  const discovered = await cli(["connectors"]);
  const selected = await cli([
    "connections",
    "connector",
    connected.connection.id,
  ]);
  assert.equal(selected.id, `upstream-${fixture.backend}`);
  for (const scheme of fixture.schemes)
    assert.ok(selected.schemes.includes(scheme));
  assert.equal(selected.upstream.verification, "not-certified");
  assert.ok(discovered.some((item) => item.id === selected.id));
  assert.ok(!JSON.stringify(discovered).includes(credential));
  const dataset = await cli([
    "datasets",
    "create",
    await input("dataset", {
      name: "Sales",
      connectionId: connected.connection.id,
      schema: fixture.schema,
      table: fixture.table,
      columns: [fixture.tenant, "country", fixture.amount],
    }),
  ]);
  const query = {
    datasetId: dataset.id,
    metrics: [{ field: fixture.amount, op: "sum", as: "revenue" }],
  };
  const definition = {
    title: "Upstream installed CLI",
    filters: [
      { field: "country", label: "Country", type: "text", op: "contains" },
    ],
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
      allowedOrigins: [iframeOrigin],
      rowFilters: [{ field: fixture.tenant, op: "eq", value: "alpha" }],
    }),
  ]);
  const scoped = {
    FLASHBOARD_TOKEN: session.token,
    FLASHBOARD_ORIGIN: iframeOrigin,
  };
  assert.equal(
    (await cli(["chart", "query", dashboard.id, "total"], scoped)).rows[0]
      .revenue,
    fixture.total,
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
    fixture.filtered,
  );
  const csv = join(directory, "scoped.csv");
  await cli(["chart", "export", dashboard.id, "total", csv], scoped);
  assert.equal(
    await readFile(csv, "utf8"),
    `"revenue"\r\n"${fixture.total}"\r\n`,
  );
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  await writeFile(
    join(directory, "host/.env"),
    `FLASHBOARD_URL=${base}\nFLASHBOARD_IFRAME_ORIGIN=${iframeOrigin}\nFLASHBOARD_ADMIN_TOKEN=${admin}\nFLASHBOARD_DASHBOARD_ID=${dashboard.id}\nFLASHBOARD_ROW_FILTERS=${JSON.stringify([{ field: fixture.tenant, op: "eq", value: "alpha" }])}\nHOST_ORIGIN=${origin}\nPORT=${port}\n`,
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
        Origin: iframeOrigin,
        "Content-Type": "application/json",
      },
      body: "{}",
    },
  );
  assert.equal(scopedResponse.status, 200);
  assert.equal((await scopedResponse.json()).rows[0].revenue, fixture.total);
  if (verifyBrowser) {
    const { chromium, expect } = await import("@playwright/test");
    browser = await chromium.launch({ headless: true });
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport });
      try {
        const page = await context.newPage();
        await page.goto(origin);
        const frame = page.frameLocator("#dashboard");
        await expect(
          frame.getByRole("heading", { name: definition.title, exact: true }),
        ).toBeVisible();
        const card = frame.locator("article").filter({
          has: frame.getByRole("heading", { name: "Revenue", exact: true }),
        });
        await card.getByRole("button", { name: "View data" }).click();
        await expect(card.getByRole("table")).toContainText(
          String(fixture.total),
        );
        await frame
          .getByRole("textbox", { name: "Country", exact: true })
          .fill("C");
        await expect(card.getByRole("table")).toContainText(
          String(fixture.filtered),
        );
        const pending = page.waitForEvent("download");
        await card
          .getByRole("button", {
            name: "Download CSV for Revenue",
            exact: true,
          })
          .click();
        const downloaded = await pending;
        assert.equal(
          await readFile(await downloaded.path(), "utf8"),
          `"revenue"\r\n"${fixture.filtered}"\r\n`,
        );
        await frame.getByRole("button", { name: /Clear filters/ }).click();
        await expect(card.getByRole("table")).toContainText(
          String(fixture.total),
        );
        for (const html of [
          await page.content(),
          await frame.locator("body").innerHTML(),
        ]) {
          assert.ok(!html.includes(admin) && !html.includes(credential));
        }
      } finally {
        await context.close();
      }
    }
  }
  console.log(
    JSON.stringify({
      backend: fixture.backend,
      passed: [
        "installed CLI connection and catalog",
        "dataset and dashboard preflight/create",
        "scoped query and viewer filtering",
        "scoped CSV export",
        "generated host iframe markup",
        "generated host signed session and real upstream query",
      ],
      browserVerified: verifyBrowser,
    }),
  );
} finally {
  if (browser) await browser.close();
  if (host) {
    host.kill("SIGTERM");
    const timer = setTimeout(() => host.kill("SIGKILL"), 5000);
    await hostClosed;
    clearTimeout(timer);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
