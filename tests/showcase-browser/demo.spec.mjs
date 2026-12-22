import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("visitor can try a real iframe, filter revenue and download CSV without setup", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Your agent builds it.",
  );
  await page.getByRole("link", { name: "Try the dashboard" }).click();
  const frame = page.frameLocator("iframe");
  const revenue = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Revenue · USD", exact: true }),
  });
  await expect(revenue).toContainText("280,200");
  await frame.getByRole("textbox", { name: "Country · try US" }).fill("US");
  await expect(revenue).toContainText("105,900");
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Where revenue comes from",
      exact: true,
    }),
  });
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.getByRole("table")).toContainText("US");
  const downloading = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Where revenue comes from" })
    .click();
  const download = await downloading;
  expect(await readFile(await download.path(), "utf8")).toBe(
    '"country","revenue"\r\n"US","105900"\r\n',
  );
  await frame.getByRole("button", { name: "Clear filters" }).click();
  await expect(revenue).toContainText("280,200");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("the pre-rendered chart hydrates, filters and resets without errors", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/");
  const market = page.getByRole("complementary", {
    name: "Sample revenue by market",
  });
  await expect(market).toContainText("$280,200");
  await market.getByRole("button", { name: "US", exact: true }).click();
  await expect(market).toContainText("$105,900");
  await market.getByRole("button", { name: "All", exact: true }).click();
  await expect(market).toContainText("$280,200");
  expect(errors).toEqual([]);
});
test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the product, installation and guides remain readable", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("main")).toContainText("Claude Code");
    await expect(page.locator("main")).toContainText("npx skills add");
    const links = await page
      .locator("#guides a")
      .evaluateAll((nodes) => nodes.map((a) => a.href));
    expect(links).toHaveLength(3);
    for (const url of [page.url(), ...links]) {
      expect((await page.goto(url)).status()).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("main h2").first()).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  });
});
