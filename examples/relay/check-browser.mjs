import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  for (const width of [1440, 768, 390, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 980 },
      offline: true,
    });
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push("Unexpected network request");
    });
    await page.goto(new URL("dist/index.html", import.meta.url).href);
    await page.evaluate(() => document.fonts.ready);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const cost = () =>
      page.locator('[aria-label="Estimated cost"] .fs-amount').innerText();
    const usage = () =>
      page.locator('[aria-label="Metered usage"]').innerText();
    const first = page.locator(".log tbody tr").first();
    const workspace = page.getByLabel("Sample workspace");
    const initial = await cost();
    const fit = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await fit();
    assert.match(await usage(), /116 distinct/);
    await button("Simulate request").click();
    const updated = await cost();
    assert.equal(updated, "$" + (Number(initial.slice(1)) + 0.08).toFixed(2));
    assert.match(await usage(), /117 distinct/);
    assert.match(await first.innerText(), /Accepted/);
    const id = await first.locator("td").first().innerText();
    await button("Replay event").press("Enter");
    assert.equal(await cost(), updated);
    assert.equal(await first.locator("td").first().innerText(), id);
    assert.match(await first.innerText(), /Duplicate.*\$0.00/s);
    assert.match(await usage(), /117 distinct/);
    await button("Events only").click();
    assert.equal(await page.locator(".fs-report").count(), 0);
    await button("With FlashBoard").click();
    assert.equal(await cost(), updated);
    await button("Swift").click();
    assert.notEqual(await cost(), updated);
    await workspace.selectOption("Juniper");
    assert.match(await usage(), /44 distinct/);
    assert.equal(await button("All").getAttribute("aria-pressed"), "true");
    const other = await cost();
    await page.getByLabel("Simulated model").selectOption("Cobalt");
    await button("Simulate request").click();
    assert.equal(await cost(), "$" + (Number(other.slice(1)) + 0.2).toFixed(2));
    await workspace.selectOption("Northstar");
    assert.equal(await cost(), updated);
    await button("Reset workspace").click();
    assert.equal(await cost(), initial);
    await page.locator("summary").click();
    assert.equal(
      await page
        .getByRole("table", { name: "Daily spend" })
        .locator("tbody tr")
        .count(),
      14,
    );
    await button("View code").click();
    const dialog = page.getByRole("dialog");
    assert.match(await dialog.innerText(), /import \{ AIUsageDashboard \}/);
    assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
    await page.keyboard.press("Escape");
    assert.equal(await dialog.isVisible(), false);
    await fit();
    assert.deepEqual(errors, []);
    console.log(width, "passed", initial, updated, other);
    await page.close();
  }
} finally {
  await browser.close();
}
