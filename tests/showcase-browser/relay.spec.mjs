import { test, expect } from "@playwright/test";

test("Built with FlashBoard connects both languages to the same working sample", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('#start a[href$="built-with-flashboard/#relay"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Relay");
  await page.getByRole("link", { name: /简体中文/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await expect(page.locator("video track[default]")).toHaveAttribute(
    "srcLang",
    "zh",
  );
  await expect(page.locator("a[download]")).toHaveAttribute(
    "href",
    /relay\.tar\.gz$/,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: /打开交互演示/ }).click();
  const cost = page.locator('[aria-label="Estimated cost"] .fs-amount');
  await expect(cost).toHaveText("$17.23");
  await page.getByRole("button", { name: "Simulate request" }).click();
  await expect(cost).toHaveText("$17.31");
  await page.getByRole("button", { name: "Replay event" }).click();
  await expect(cost).toHaveText("$17.31");
  await expect(
    page.locator("tbody").last().locator("tr").first(),
  ).toContainText("Duplicate");
  await page.getByRole("button", { name: "View code" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "npm install @flash_board/ai-usage@0.1.1",
  );
});
