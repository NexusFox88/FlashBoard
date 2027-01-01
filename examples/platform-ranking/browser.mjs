import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./server.mjs";
const host = await serve();
let browser;
try {
  browser = await chromium.launch();
  for (const mode of ["bearer", "cookie"])
    for (const width of [1200, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 920 } });
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const button = (name) => page.getByRole("button", { name, exact: true });
      const rows = page.getByTestId("ranking").locator("tbody tr");
      async function top(name, score) {
        await rows.first().getByText(name, { exact: true }).waitFor();
        assert.equal(await rows.count(), 10);
        assert.equal(
          await rows.first().locator("[data-score]").getAttribute("data-score"),
          String(score),
        );
        assert.ok(!(await rows.allTextContents()).join().includes("Outside"));
      }
      const seen = page.waitForRequest(
        (request) => request.url() === host.url + "/report",
      );
      await page.goto(host.url + "/?auth=" + mode);
      const request = await seen;
      const auth = await request.headerValue("authorization");
      assert.equal(!!auth, mode === "bearer");
      assert.equal(!!(await request.headerValue("cookie")), mode === "cookie");
      const headers = auth ? { Authorization: auth } : {};
      await page.getByText("Matches the original global ranking.").waitFor();
      await top("Ari", 1000);
      assert.equal(await rows.getByText("Mina").count(), 0);
      const firstBar = page.locator(".recharts-bar-rectangle path").first();
      await firstBar.click();
      await top("Mina", 360);
      assert.equal(await button("Forum").getAttribute("aria-pressed"), "true");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      if (process.env.SCREENSHOTS)
        await page.screenshot({
          path: process.env.SCREENSHOTS + "/ranking-" + mode + width + ".png",
          fullPage: true,
        });
      await button("All platforms").click();
      await top("Ari", 1000);
      await button("Video").press("Enter");
      await top("Bea", 630);
      await button("Social").click();
      await top("Ari", 580);

      // Hold an already parsed success. Aborting the network alone cannot pass this test.
      await page.evaluate(() => {
        const fetch = window.fetch;
        window.fetch = async (...args) => {
          const response = await fetch(...args);
          if (args[0] === "/report" && args[1].body.includes("Forum")) {
            const json = response.json.bind(response);
            response.json = async () => {
              const result = await json();
              await new Promise((release) => {
                window.release = release;
              });
              return result;
            };
          }
          return response;
        };
      });
      await button("Forum").click();
      await page.waitForFunction(() => !!window.release);
      await page.getByText("Updating rankings…").waitFor();
      assert.equal(
        await page.getByText("No users on this platform.").count(),
        0,
      );
      await button("Video").click();
      await top("Bea", 630);
      await page.evaluate(() => window.release());
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await top("Bea", 630);
      await button("Revoke access").click();
      await page.getByText("Access revoked. Reports are hidden.").waitFor();
      assert.equal(await rows.count(), 0);
      await button("Restore access").click();
      await top("Ari", 1000);
      // Revoke out of band so the next filter really hits the protected endpoint.
      await page.request.post(host.url + "/session", {
        headers,
        data: { allowed: false },
      });
      const denied = page.waitForResponse(
        (r) => r.url().endsWith("/report") && r.status() === 403,
      );
      await button("Video").click();
      await denied;
      await page.getByRole("alert").waitFor();
      assert.equal(await rows.count(), 0);
      assert.equal(await page.locator(".plot").count(), 0);
      await page.request.post(host.url + "/session", {
        headers,
        data: { allowed: true },
      });
      await button("Retry").click();
      await top("Ari", 1000);
      assert.deepEqual(errors, []);
      console.log(
        mode,
        width +
          "px passed · global / bar / reset / keyboard / stale success / revoke / retry",
      );
      await page.close();
    }
} finally {
  await browser?.close();
  await host.close();
}
