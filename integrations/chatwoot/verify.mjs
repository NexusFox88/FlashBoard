// Run outside the checkout, from an empty npm consumer directory.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createViewerClient } from "@flash_board/client/viewer";
import { demo } from "./node_modules/@flash_board/chatwoot/demo/run.mjs";
let checkpoint = "startup";
try {
  await demo(
    async ({
      email,
      password,
      chat,
      bi,
      app,
      links,
      customers,
      agent,
      account,
      board,
      newCode,
      cli,
    }) => {
      const browser = await chromium.launch();
      const page = await browser.newPage({
        viewport: { width: 1560, height: 940 },
      });
      const panel = page.frameLocator('iframe[src="' + app + '/"]');
      const report = panel.frameLocator("iframe");
      page.setDefaultTimeout(20000);
      page.on("response", (r) => {
        if (
          r.status() >= 400 &&
          [app, chat, bi].includes(new URL(r.url()).origin)
        )
          console.log(
            "HTTP",
            r.status(),
            new URL(r.url()).pathname
              .slice(0, 65)
              .replace(/[a-zA-Z0-9_-]{24,}/g, "…"),
          );
      });
      async function open(i) {
        checkpoint = "conversation " + (i + 1);
        await page.goto(links[i]);
        await page.getByText("Order history", { exact: true }).first().click();
        await panel.locator("header").waitFor();
      }
      async function current() {
        const src = new URL(await panel.locator("iframe").getAttribute("src"));
        assert.equal(src.origin, bi);
        const key = new URLSearchParams(src.hash.slice(1)).get("token");
        assert(key);
        const client = createViewerClient({
          baseUrl: bi,
          token: key,
          fetch: (url, init) =>
            fetch(url, { ...init, headers: { ...init.headers, Origin: bi } }),
        });
        return async () =>
          Number((await client.queryChart(board, "sales")).rows[0].revenue_usd);
      }
      const metric = (value) =>
        report
          .locator(".fb-metric")
          .filter({ hasText: value })
          .first()
          .waitFor();
      try {
        checkpoint = "login";
        await page.goto(chat + "/app/login");
        await page
          .locator(
            'input[name="email_address"],input[autocomplete="email"],[data-testid=email_input] input,input[data-testid=email_input]',
          )
          .first()
          .fill(email);
        await page.locator("input[type=password]").first().fill(password);
        await page.locator("button[type=submit]").first().click();
        await page.waitForURL(/\/app\/accounts\//);
        console.log("Authenticated in Chatwoot");
        cli("register");
        await open(0);
        checkpoint = "pair";
        const code = await newCode();
        await panel.locator("#code").fill(code);
        await panel
          .getByRole("button", { name: "Connect", exact: true })
          .click();
        checkpoint = "customer A";
        await metric("160");
        const a = await current();
        assert.equal(await a(), 160);
        await report.getByText("JUN-102", { exact: true }).first().waitFor();
        assert(
          !/OTHER-901|JUN-201/.test(await report.locator("body").innerText()),
        );
        checkpoint = "filter";
        await report.getByLabel("Order status", { exact: true }).fill("paid");
        await metric("120");
        console.log("Customer A 160, paid 120, other account excluded");
        await open(1);
        checkpoint = "customer B";
        await metric("315");
        await report.getByText("JUN-201", { exact: true }).first().waitFor();
        const b = await current();
        assert.equal(await b(), 315);
        const denied = (e) => [401, 403].includes(e.status);
        await assert.rejects(a, denied);
        console.log("Customer B 315, previous viewer revoked");
        await open(2);
        checkpoint = "no orders";
        await metric(/^0$/);
        await assert.rejects(b, denied);
        const inner = page.frames().find((f) => f.url().startsWith(app + "/"));
        const failures = await inner.evaluate(
          async ({ agent, code, account, customers }) => {
            const post = async (path, data) =>
              (
                await fetch("/" + path, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(data),
                })
              ).status;
            return [
              await post("pair", { agent, code }),
              await post("viewer", {
                session: sessionStorage.getItem("reports"),
                agent,
                account,
                conversation: customers[2].id,
                contact: customers[0].contact,
              }),
            ];
          },
          { agent, code, account, customers },
        );
        assert.deepEqual(failures, [403, 403]);
        await panel.locator("#lock").click();
        await panel.locator("#code").waitFor();
        assert.equal(await panel.locator("iframe").count(), 0);
        cli("unregister");
        cli("unregister");
        console.log(
          "No orders, code replay denied, mismatched contact denied, disconnected and unregistered",
        );
      } finally {
        await browser.close();
      }
    },
  );
} catch (e) {
  console.error(
    "Verification failed at",
    checkpoint,
    e.publicMessage || "",
    e.name,
    e.status || "",
  );
  process.exitCode = 1;
}
