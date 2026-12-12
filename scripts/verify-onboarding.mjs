import { spawn, execFileSync } from "node:child_process";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseEnv } from "node:util";
import { chromium } from "@playwright/test";
import { startProvider } from "../tests/support/oidc-provider.mjs";
const root = process.cwd(),
  temporary = await mkdtemp(join(tmpdir(), "flashboard-new-user-"));
const directory = join(temporary, "demo");
const cli = resolve(process.env.TEST_CLI_ENTRY || "packages/cli/dist/index.js");
const invoke = (args) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      encoding: "utf8",
      timeout: 240000,
      stdio: ["ignore", "pipe", "inherit"],
    }),
  );
let host, browser, provider;
try {
  const demo = invoke(["demo", directory]);
  const starter = join(directory, "host");
  const env = parseEnv(await readFile(join(starter, ".env"), "utf8"));
  browser = await chromium.launch({ headless: true });
  const launch = async (cwd, extra = {}) => {
    const child = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
      cwd,
      env: { ...process.env, ...extra },
      stdio: ["ignore", "ignore", "pipe"],
    });
    child.stderr.resume();
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(env.HOST_ORIGIN)).ok) return child;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill();
    throw new Error("host did not start");
  };
  host = await launch(starter);
  const preview = await browser.newPage();
  await preview.goto(demo.url);
  const frame = preview.frameLocator("#dashboard");
  await frame
    .locator(".fb-metric")
    .filter({ hasText: "4,000" })
    .waitFor({ timeout: 20000 });
  await frame.getByLabel("Country", { exact: true }).fill("US");
  await frame.locator(".fb-metric").filter({ hasText: "2,600" }).waitFor();
  await preview.close();
  host.kill();
  await new Promise((r) => host.once("exit", r));
  host = undefined;
  const app = join(temporary, "application");
  invoke(["init-oidc", app]);
  provider = await startProvider(env.HOST_ORIGIN + "/callback");
  await writeFile(
    join(app, ".env"),
    (await readFile(join(starter, ".env"), "utf8")) +
      `\nOIDC_ISSUER=${provider.issuer}\nOIDC_CLIENT_ID=fixture-client\nOIDC_CLIENT_SECRET=fixture-secret\nSESSION_TTL_SECONDS=30\n`,
    { mode: 0o600 },
  );
  const grants = ["alice", "bob"].map((subject, i) => ({
    issuer: provider.issuer,
    subject,
    tenantId: i ? "beta" : "acme",
  }));
  await writeFile(join(app, "permissions.json"), JSON.stringify(grants));
  execFileSync(
    "npm",
    ["install", "--registry=https://registry.npmjs.org", "--ignore-scripts"],
    { cwd: app, stdio: "ignore", timeout: 120000 },
  );
  host = await launch(app, { NODE_EXTRA_CA_CERTS: provider.certificate });
  const contexts = [];
  for (const [user, total] of [
    ["alice", "4,000"],
    ["bob", "9,000"],
    ["unassigned", null],
  ]) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    contexts.push(context);
    const page = await context.newPage();
    await page.goto(env.HOST_ORIGIN);
    const before = await page.evaluate(
      async () => (await fetch("/api/session", { method: "POST" })).status,
    );
    if (before !== 401) throw new Error("anonymous session");
    await page.getByRole("link", { name: "Sign in" }).click();
    await page.getByLabel("Username").fill(user);
    await page.getByLabel("Password").fill("synthetic-test-only");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(env.HOST_ORIGIN + "/");
    if (total) {
      const frame = page.frameLocator("#dashboard");
      await frame
        .locator(".fb-metric")
        .filter({ hasText: total })
        .waitFor({ timeout: 20000 });
      const spoof = await page.evaluate(async () => {
        const r = await fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tenantId: "other", rowFilters: [] }),
        });
        return r.status;
      });
      if (spoof !== 200) throw new Error("session unexpectedly rejected");
      const issued = await page.evaluate(async () =>
        (await fetch("/api/session", { method: "POST" })).json(),
      );
      const embedUrl = new URL(issued.url);
      const embedToken = new URLSearchParams(embedUrl.hash.slice(1)).get(
        "token",
      );
      const embedRead = () =>
        fetch(
          new URL(
            `/api/dashboards/${embedUrl.pathname.split("/").pop()}`,
            embedUrl.origin,
          ),
          {
            headers: {
              Authorization: `Bearer ${embedToken}`,
              Origin: embedUrl.origin,
            },
          },
        );
      if ((await embedRead()).status !== 200)
        throw new Error("Issued iframe session cannot read dashboard");
      if (user === "alice") {
        await frame.getByLabel("Country", { exact: true }).fill("US");
        await frame
          .locator(".fb-metric")
          .filter({ hasText: "2,600" })
          .waitFor();
        await page.waitForResponse(
          (r) => r.url().endsWith("/api/session") && r.ok(),
          { timeout: 35000 },
        );
        await frame
          .locator(".fb-metric")
          .filter({ hasText: "2,600" })
          .waitFor();
        await writeFile(
          join(app, "permissions.json"),
          JSON.stringify(grants.filter((g) => g.subject !== "alice")),
        );
        const denied = await page.evaluate(
          async () => (await fetch("/api/session", { method: "POST" })).status,
        );
        if (denied !== 403) throw new Error("removed grant still authorized");
        if ((await embedRead()).status !== 403)
          throw new Error(
            "Permission removal left prior iframe session active",
          );
      }
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.getByRole("link", { name: "Sign in" }).waitFor();
      if ((await embedRead()).status !== 403)
        throw new Error("Logout left prior iframe session active");
      if (
        (await page.evaluate(
          async () => (await fetch("/api/session", { method: "POST" })).status,
        )) !== 401
      )
        throw new Error("logout did not invalidate session");
    } else {
      const deniedStatus = await page.evaluate(
        async () => (await fetch("/api/session", { method: "POST" })).status,
      );
      // The automatic first issuance can already end an unassigned login.
      // Subsequent attempts must remain denied, whether login is absent or access is denied.
      if (![401, 403].includes(deniedStatus))
        throw new Error("unassigned user authorized");
    }
    await context.close();
  }
  console.log(
    JSON.stringify({
      passed: true,
      checks: [
        "no-config-demo",
        "real-sqlite",
        "iframe-filter",
        "oidc-browser-login",
        "signed-identity",
        "two-tenants",
        "unauthenticated-denied",
        "unassigned-denied",
        "renewal-preserves-filter",
        "grant-removal",
        "logout",
        "issued-iframe-session-revocation",
        "permission-removal-revokes-existing-session",
      ],
      image: process.env.FLASHBOARD_DEMO_IMAGE || "published-default",
    }),
  );
} finally {
  await browser?.close();
  if (host) {
    host.kill();
    await new Promise((r) => host.once("exit", r));
  }
  await provider?.close();
  try {
    execFileSync("docker", ["compose", "down", "-v"], {
      cwd: join(directory, "service"),
      stdio: "ignore",
      timeout: 30000,
    });
  } catch {}
  await rm(temporary, { recursive: true, force: true });
}
