// The interactive CLI prints ephemeral login details. Never forward its output to CI.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const isolated = process.argv[2];
const cwd = isolated
  ? mkdtempSync(join(tmpdir(), "order-inbox-"))
  : process.cwd();
const args = isolated
  ? ["--yes", "@flash_board/chatwoot@" + isolated, "demo"]
  : ["--no-install", "flashboard-chatwoot", "demo"];
const child = spawn("npx", args, { cwd, stdio: "pipe", timeout: 480000 });
const exit = once(child, "exit");
child.stderr.resume();
let buffer = "",
  browser;
const ready = new Promise((resolve, reject) => {
  child.stdout.on("data", (data) => {
    buffer += data.toString();
    if (/Pairing code \(5 minutes\): [\w-]{43}/.test(buffer)) resolve();
  });
  child.on("exit", () => reject(Error("Demo stopped before login")));
});
let stage = "npx start";
try {
  await ready;
  const [, login, email, password] = buffer.match(
    /Sign in at (\S+) as (\S+) with password (\S+)/,
  );
  const [, code] = buffer.match(/Pairing code \(5 minutes\): ([\w-]{43})/);
  const [, conversation] = buffer.match(/select Order history: (\S+)/);
  buffer = "";
  stage = "agent sign-in";
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1560, height: 940 },
  });
  await page.goto(login);
  await page
    .locator(
      'input[name="email_address"],input[autocomplete="email"],[data-testid=email_input] input,input[data-testid=email_input]',
    )
    .first()
    .fill(email);
  await page.locator("input[type=password]").first().fill(password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForURL(/\/app\/accounts\//);
  stage = "open report";
  await page.goto(conversation);
  await page.getByText("Order history", { exact: true }).first().click();
  const panel = page.frameLocator('iframe[src^="http://127.0.0.1:"]').first();
  await panel.locator("#code").fill(code);
  await panel
    .locator("button")
    .filter({ hasText: /^Connect$/ })
    .click();
  await panel
    .frameLocator("iframe")
    .locator(".fb-metric")
    .filter({ hasText: "160" })
    .first()
    .waitFor();
  stage = "disconnect";
  await panel.locator("#lock").click();
  await panel.locator("form").waitFor();
  assert.equal(await panel.locator("iframe").count(), 0);
  console.log("npx: signed in as an agent, paired, read $160 and disconnected");
} catch {
  console.error("npx check failed at", stage);
  process.exitCode = 1;
} finally {
  await browser?.close();
  child.stdin.end();
  const [status] = await exit;
  if (isolated) rmSync(cwd, { recursive: true, force: true });
  if (status !== 0) process.exitCode = 1;
}
