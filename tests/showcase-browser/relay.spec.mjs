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

test("Pulsix Grid keeps both repeated hours and links upstream in both languages", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('#start a[href$="#pulsix-grid"]').click();
  const sample = page.locator("#pulsix-grid");
  for (const zh of [false, true]) {
    await expect(page.locator("html")).toHaveAttribute(
      "lang",
      zh ? "zh-Hans" : "en",
    );
    await expect(sample.locator("summary")).toBeInViewport();
    const rows = sample.locator("tbody tr");
    await expect(rows.nth(0).locator("th,td")).toHaveText([
      "01:00 CDT",
      "0",
      "0",
      zh ? "实测" : "Actual",
    ]);
    await expect(rows.nth(1).locator("th,td")).toHaveText([
      "01:00 CST",
      "4.8",
      "1.2",
      zh ? "估算" : "Estimated",
    ]);
    await expect(
      sample.locator(
        'a[href="https://github.com/Zebrix-Group/pulsix-grid/pull/33"]',
      ),
    ).toHaveCount(1);
    await expect(sample.locator('a[href*="/web/MeterPanel.tsx#"]')).toHaveCount(
      2,
    );
    expect(
      await sample.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await sample.locator("summary").press("Enter");
    await expect(sample.locator("table")).toBeHidden();
    await sample.locator("summary").press("Space");
    await expect(sample.locator("table")).toBeVisible();
    if (!zh) await sample.locator("a[hreflang]").click();
  }
});

test("Chatwoot connects both guides to an installable order dashboard", async ({
  page,
}) => {
  await page.goto("./integrations/");
  await page.locator('a[href="../built-with-flashboard/#chatwoot"]').click();
  for (const zh of [false, true]) {
    const app = page.locator("#chatwoot");
    await expect(app.getByRole("heading")).toBeVisible();
    await expect(app.locator("pre")).toHaveText(
      "npx --yes @flash_board/chatwoot@0.1.0 demo",
    );
    await expect(app.locator("tbody tr")).toHaveCount(3);
    await expect(app).toContainText("9,900");
    await expect(
      app.locator('a[href*="/integrations/chatwoot/"]'),
    ).toHaveAttribute("href", zh ? /README.zh-CN.md$/ : /README.md$/);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (!zh) await app.locator('a[hreflang="zh-Hans"]').click();
  }
});

test("Node SDK links the local report to both setup guides", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('#start a[href$="#node-sdk"]').click();
  const sample = page.locator("#node-sdk");
  for (const zh of [false, true]) {
    await expect(sample.getByRole("heading")).toBeInViewport();
    await expect(sample.locator("code")).toContainText(
      "npm install @flash_board/sdk@0.4.0",
    );
    await expect(sample).toContainText("30%");
    await expect(sample.locator("a[href*='github.com']")).toHaveAttribute(
      "href",
      "https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README" +
        (zh ? ".zh-CN" : "") +
        ".md",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (!zh) await sample.locator('[hreflang="zh-Hans"]').click();
  }
});
