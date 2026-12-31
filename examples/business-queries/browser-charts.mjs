import { chromium } from "playwright";
import assert from "node:assert/strict";
import { once } from "node:events";

process.env.PORT = "0";
const { default: server } = await import("./preview.mjs");
if (!server.listening) await once(server, "listening");
const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 1040 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let reads = 0;
    page.on("request", (r) => {
      if (r.url().endsWith("/report")) reads++;
    });
    await page.goto("http://127.0.0.1:" + server.address().port);
    const margin = page.getByRole("status");
    await page.getByText("Margin 14.0%").waitFor();
    assert.equal(reads, 1);
    const re = page.locator(".recharts-bar-rectangle path");
    await re.nth(1).click();
    await page.getByText("Margin 14.0%").waitFor();
    await page.getByText(/0 excluded/).waitFor();
    await page.getByText("Priced orders").click();
    await page.locator("tbody tr").first().waitFor();
    assert.equal(await page.locator("tbody tr").count(), 2);
    await page.getByText("Back", { exact: true }).click();
    await page.getByText(/0 excluded/).waitFor();
    await page.getByText("All regions").click();
    await page.getByText(/1 excluded/).waitFor();
    const ec = page.locator(
      '[aria-label="Revenue in ECharts"] svg path[fill="#07867d"]',
    );
    await ec.first().click();
    await page.getByText("Margin unknown").waitFor();
    assert.equal(await re.count(), 1);
    await page.getByText("All regions").click();
    await page.getByRole("button", { name: /West/ }).press("Enter");
    await page.getByText(/0 excluded/).waitFor();
    assert.ok((await margin.textContent()).includes("14.0%"));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "Both chart renderers, filters, explanation and drill verified at " +
        width +
        "px",
    );
  }
} finally {
  await browser.close();
  server.close();
}
