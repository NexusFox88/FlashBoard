import { spawn, execFileSync } from "node:child_process";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseEnv } from "node:util";
import { chromium, expect } from "@playwright/test";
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
    permissions: i
      ? {}
      : {
          filters: true,
          stateControls: ["country"],
          details: true,
          exportCsv: true,
        },
  }));
  await writeFile(join(app, "permissions.json"), JSON.stringify(grants));
  execFileSync(
    "npm",
    ["install", "--registry=https://registry.npmjs.org", "--ignore-scripts"],
    { cwd: app, stdio: "ignore", timeout: 120000 },
  );
  host = await launch(app, { NODE_EXTRA_CA_CERTS: provider.certificate });
  // Deliberately keep the cookies, storage and history of the same browser.
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  let previousRead;
  for (const [user, total] of [
    ["alice", "4,000"],
    ["bob", "9,000"],
    ["unassigned", null],
  ]) {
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
    if (previousRead && (await previousRead()).status !== 403)
      throw new Error("Switching logins restored a previous session");
    if (total) {
      const frame = page.frameLocator("#dashboard");
      await frame
        .locator(".fb-metric")
        .filter({ hasText: total })
        .waitFor({ timeout: 20000 });
      const reader = async () => {
        // Use the very session returned to a browser that tried to replace the policy.
        const issued = await page.evaluate(async () => {
          const r = await fetch("/api/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tenantId: "other",
              rowFilters: [],
              permissions: { details: true, exportCsv: true },
            }),
          });
          if (!r.ok) throw new Error("session unexpectedly rejected");
          return r.json();
        });
        const url = new URL(issued.url);
        const token = new URLSearchParams(url.hash.slice(1)).get("token");
        const endpoint = new URL(
          "/api/dashboards/" + url.pathname.split("/").at(-1),
          url.origin,
        );
        const headers = {
          Authorization: "Bearer " + token,
          Origin: url.origin,
          "Content-Type": "application/json",
        };
        const read = (chart) =>
          fetch(endpoint.href + (chart ? "/charts/" + chart + "/query" : ""), {
            headers,
            redirect: "error",
            ...(chart ? { method: "POST", body: '{"filters":[]}' } : {}),
          });
        const metric = await read("total");
        if (
          !metric.ok ||
          Number((await metric.json()).rows[0]?.revenue) !==
            Number(total.replaceAll(",", ""))
        )
          throw new Error("Browser input changed the tenant scope");
        return read;
      };
      let embedRead = await reader();
      const toolbar = page.getByRole("form", { name: "Application filters" });
      const country = toolbar.getByLabel("Country", { exact: true });
      const orders = frame.getByRole("heading", {
        name: "Orders",
        exact: true,
      });
      const summaryOnly = async (read) => {
        await expect(toolbar).toBeHidden();
        await expect(orders).toHaveCount(0);
        await expect(
          frame.getByRole("button", { name: /Download .*CSV/ }),
        ).toHaveCount(0);
        const denied = await read("orders");
        if (
          denied.status !== 403 ||
          (await denied.json()).error?.code !== "VIEWER_OPERATION_DENIED"
        )
          throw new Error("Summary viewer can query order details");
      };
      if ((await embedRead()).status !== 200)
        throw new Error("Issued iframe session cannot read dashboard");
      if (user === "alice") {
        await expect(orders).toBeVisible();
        if ((await embedRead("orders")).status !== 200)
          throw new Error("Authorized details unavailable");
        await country.fill("US");
        await toolbar.getByRole("button", { name: "Apply filters" }).click();
        await expect(frame.getByLabel("Country", { exact: true })).toHaveValue(
          "US",
        );
        await frame
          .locator(".fb-metric")
          .filter({ hasText: "2,600" })
          .waitFor();
        await Promise.all([
          page.waitForResponse(
            (r) => r.url().endsWith("/api/session") && r.ok(),
            { timeout: 35000 },
          ),
          page.waitForResponse(
            (r) => r.url().endsWith("/charts/total/query") && r.ok(),
            { timeout: 40000 },
          ),
        ]);
        await expect(frame.locator(".fb-metric")).toHaveText("2,600");
        await expect(country).toHaveValue("US");
        // Capture a fresh session so that TTL expiry cannot account for revocation.
        const privileged = await reader();
        if ((await privileged("orders")).status !== 200)
          throw new Error("Fresh finance grant unavailable");
        grants[0].permissions = {};
        await writeFile(join(app, "permissions.json"), JSON.stringify(grants));
        await page.getByRole("button", { name: "Refresh session" }).click();
        await expect(frame.locator(".fb-metric")).toHaveText("4,000", {
          timeout: 15000,
        });
        if ((await privileged()).status !== 403)
          throw new Error("Downgrade kept finance access");
        embedRead = await reader();
        await summaryOnly(embedRead);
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
      } else {
        await summaryOnly(embedRead);
        await expect(frame.locator("body")).not.toContainText(
          /4,000|2,600|acme/i,
        );
      }
      previousRead = embedRead;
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
  }
  await context.close();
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
        "same-browser-account-switch",
        "browser-policy-override-ignored",
        "authenticated-host-filter",
        "permission-downgrade-clears-filter-and-orders",
        "summary-direct-query-denied",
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
