import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import pg from "pg";
import { chromium } from "playwright";
import { listen } from "./server.mjs";

// Only use an explicitly selected local model. CI exercises the SDK's HTTP
// adapter with a deterministic completion instead of depending on a model.
const real = process.argv.includes("--model");
if (!process.env.DATABASE_URL)
  throw Error("Set DATABASE_URL. Live tests need CREATEDB.");
const url = new URL(process.env.DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname))
  throw Error("Use a disposable local PostgreSQL instance.");
let calls = 0;
const fixture = createServer((req, res) => {
  calls++;
  assert.equal(req.url, "/v1/chat/completions");
  res.writeHead(200, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      id: "fixture",
      created: 1,
      model: "test",
      object: "chat.completion",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "Test answer" },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 },
    }),
  );
});
const admin = new pg.Client({ connectionString: url.href });
const name = "relay_test_" + randomBytes(8).toString("hex");
await admin.connect();
await admin.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
const secret = () => randomBytes(20).toString("hex");
let app, browser;
try {
  if (!real)
    await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
  const env = {
    DATABASE_URL: url.href,
    PORT: "0",
    RELAY_MODEL: real ? process.env.RELAY_MODEL : "test",
    RELAY_BASE_URL: real
      ? process.env.RELAY_BASE_URL
      : "http://127.0.0.1:" + fixture.address().port + "/v1",
    RELAY_INPUT_RATE: "2",
    RELAY_OUTPUT_RATE: "8",
    RELAY_OWNER_PASSWORD: secret(),
    RELAY_VIEWER_PASSWORD: secret(),
  };
  if (
    real &&
    !["localhost", "127.0.0.1"].includes(new URL(env.RELAY_BASE_URL).hostname)
  )
    throw Error("Use a local model.");
  app = await listen(env);
  browser = await chromium.launch();
  const errors = [];
  const click = (page, name) =>
    page.getByRole("button", { name, exact: true }).click();
  const capture = (p, label) =>
    process.env.RELAY_SCREENSHOTS
      ? p.screenshot({
          path: process.env.RELAY_SCREENSHOTS + "/" + label + ".png",
          fullPage: true,
        })
      : null;
  const fit = async (p) =>
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  async function login(user, width) {
    const page = await browser.newPage({ viewport: { width, height: 980 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(app.url);
    await page.getByLabel("Username").fill(user);
    if (user === "alex") {
      await page.getByLabel("Password").fill("incorrect");
      await click(page, "Sign in");
      await page.getByText("Check your username and password.").waitFor();
    }
    await page
      .getByLabel("Password")
      .fill(
        user === "alex" ? env.RELAY_OWNER_PASSWORD : env.RELAY_VIEWER_PASSWORD,
      );
    await click(page, "Sign in");
    await page.getByText("Gateway usage").waitFor();
    return page;
  }
  const owner = await login("alex", 1440);
  const viewer = await login("sam", 390);
  const post = (page, route, data = {}, origin = app.url) =>
    page.request.post(app.url + "/" + route, {
      data,
      headers: { Origin: origin },
    });
  assert.equal(
    (await post(viewer, "usage", { workspace: "Juniper" })).status(),
    403,
  );
  assert.equal((await post(viewer, "generate")).status(), 403);
  assert.equal(
    (await post(owner, "usage", {}, "https://example.org")).status(),
    403,
  );
  await click(owner, "New request");
  await click(owner, "Send request");
  await owner.locator(".response").waitFor({ timeout: 96000 });
  const [call] = (await app.db.query("SELECT * FROM relay.calls")).rows;
  assert.equal(call.state, "complete");
  assert.ok(call.input > 0 && call.output > 0);
  console.log(
    real ? "Local model" : "HTTP fixture",
    call.model,
    call.input,
    call.output,
    call.latency + "ms",
  );
  assert.equal(
    (await post(owner, "generate", { prompt: "retry", id: call.id })).status(),
    409,
  );
  await click(owner, "Replay event");
  await owner.getByText("Duplicate", { exact: true }).waitFor();
  await owner.getByText("1 distinct request", { exact: true }).waitFor();
  await capture(owner, "owner");
  await fit(owner);
  await click(owner, "Inspect latest delivery");
  await owner.getByText("Duplicate · $0.00 added").waitFor();
  await owner.keyboard.press("Escape");
  await viewer.getByText("Duplicate", { exact: true }).waitFor();
  await fit(viewer);
  await capture(viewer, "viewer");
  assert.equal(
    await viewer.getByRole("button", { name: "New request" }).count(),
    0,
  );
  await owner.getByLabel("Workspace", { exact: true }).selectOption("Juniper");
  await owner.getByText("No requests yet").waitFor();
  assert.equal(
    (
      await post(owner, "replay", { workspace: "Juniper", id: call.id })
    ).status(),
    404,
  );
  await owner
    .getByLabel("Workspace", { exact: true })
    .selectOption("Northstar");
  await click(owner, "Revoke access");
  await owner.getByText("Restore access").waitFor();
  assert.equal((await post(viewer, "usage")).status(), 403);
  await viewer
    .getByText("Workspace access revoked.")
    .waitFor({ timeout: 10000 });
  assert.equal(await viewer.locator(".fs-report").count(), 0);
  await click(owner, "Restore access");
  await owner.getByText("Revoke access").waitFor();
  const cookie = (await owner.context().cookies())[0];
  assert.ok(cookie.httpOnly);
  await click(owner, "Sign out");
  await owner.getByText("Sign in to Relay").waitFor();
  assert.equal(
    (
      await owner.request.post(app.url + "/usage", {
        headers: { Origin: app.url, Cookie: "relay=" + cookie.value },
        data: {},
      })
    ).status(),
    401,
  );
  assert.equal(
    (await app.db.query("SELECT * FROM relay.deliveries")).rowCount,
    2,
  );
  if (!real) assert.equal(calls, 1);
  assert.deepEqual(errors, []);
  await app.close();
  app = await listen(env);
  const again = await login("alex", 320);
  await again.getByText("Duplicate", { exact: true }).waitFor();
  await fit(again);
  console.log(
    "PASS: sessions, role checks, tenant isolation, one call, two deliveries, revocation, restart",
  );
} finally {
  await browser?.close();
  await app?.close();
  fixture.close();
  await admin.query("DROP DATABASE " + name);
  await admin.end();
}
