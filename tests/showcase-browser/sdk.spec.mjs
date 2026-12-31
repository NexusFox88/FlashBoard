import { test, expect } from "@playwright/test";

test("Next.js SDK entry, language links and simulated access changes", async ({
  page,
  context,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./");
  await page.getByRole("button", { name: "Copy SDK install command" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "npx --yes @flash_board/sdk@0.7.0 add",
  );
  await page.locator(".sdk-try a").click();
  for (const zh of [false, true]) {
    const app = page.locator("[data-sdk]");
    await expect(app).toHaveAttribute("data-sdk", zh ? "zh" : "en");
    const result = app.locator(".sdk-results strong");
    await expect(app.locator("#reuse")).toBeVisible();
    await expect(app.locator("article")).toContainText("14%");
    await expect(
      app.locator('article a[href$="/examples/business-queries"]'),
    ).toHaveCount(1);
    await expect(result).toHaveText("25");
    await app.getByRole("button", { name: "Prisma" }).click();
    await expect(result).toHaveText("8");
    await app.locator(".sdk-results button").first().press("Enter");
    await expect(result).toHaveText("1");
    await app
      .getByRole("button", { name: zh ? "撤销权限" : "Revoke access" })
      .click();
    await expect(app.locator(".sdk-inspect")).toContainText("403");
    await expect(app.locator(".sdk-results button")).toHaveCount(0);
    await app
      .getByRole("button", { name: zh ? "恢复权限" : "Restore access" })
      .click();
    await expect(result).toHaveText("8");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (!zh) await app.locator('[hreflang="zh-Hans"]').click();
  }
  expect(errors).toEqual([]);
});

test("SDK controls wait for scripts while the setup guide remains accessible", async ({
  page,
}) => {
  let resume;
  const pending = new Promise((resolve) => {
    resume = resolve;
  });
  await page.route(/\.js(?:\?.*)?$/, async (route) => {
    await pending;
    await route.continue();
  });
  const lab = page.locator(".sdk-lab");
  const prisma = lab.getByRole("button", { name: "Prisma" });
  const copy = page.getByRole("button", { name: "复制 SDK 安装命令" });
  try {
    await page.goto("./zh/nextjs-embedded-analytics/", { waitUntil: "commit" });
    await expect(page.locator('a[href="#setup"]').first()).toBeVisible();
    await expect(lab.locator(".sdk-results strong")).toHaveText("25");
    await expect(prisma).toBeDisabled();
    await expect(lab.locator("button:enabled")).toHaveCount(0);
    await expect(copy).toBeDisabled();
  } finally {
    resume();
  }
  await expect(copy).toBeEnabled();
  await prisma.click();
  await expect(lab.locator(".sdk-results strong")).toHaveText("8");
});

for (const zh of [false, true]) {
  test(
    "order drill, empty margin and ending a session in " +
      (zh ? "Chinese" : "English"),
    async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        "./" + (zh ? "zh/" : "") + "nextjs-embedded-analytics/#orders",
      );
      const orders = page.locator("#orders");
      await expect(orders).toHaveAttribute("aria-busy", "false");
      const button = (name) =>
        orders.getByRole("button", { name, exact: true });
      await expect(orders).toContainText("$120.00");
      await button(zh ? "查询" : "Query").click();
      await expect(orders.locator("tbody tr")).toHaveCount(4);
      await button(zh ? "单图" : "Single chart").click();
      await expect(orders.locator(".qd-bars button")).toHaveCount(2);
      await orders.locator(".qd-bars button").last().press("Enter");
      await button(zh ? "指标解释" : "Explain").click();
      await expect(orders.locator(".qd-equation strong")).toHaveText("—");
      await expect(orders.locator(".qd-link")).toHaveCount(0);
      await orders.locator(".qd-kicker button").click();
      await expect(orders).toContainText("$14.00 ÷ $100.00");
      await expect(orders.locator(".qd-equation strong")).toHaveText("14%");
      await orders.locator(".qd-link").click();
      await expect(orders.locator("tbody tr")).toHaveCount(2);
      const workspace = orders.getByRole("combobox", {
        name: zh ? "工作区" : "Workspace",
      });
      await workspace.selectOption("Brook");
      await expect(orders.locator("table")).toHaveCount(0);
      await expect(orders.locator(".qd-equation strong")).toHaveText("25%");
      await expect(orders).not.toContainText("14%");
      await workspace.selectOption("Paper");
      await expect(orders.locator(".qd-equation strong")).toHaveText("14%");
      await button(zh ? "结束会话" : "End session").click();
      await expect(orders).toContainText("403");
      await expect(orders.locator("table")).toHaveCount(0);
      await expect(orders).not.toContainText("$");
      await button(zh ? "恢复会话" : "Restore session").click();
      await expect(orders).toContainText("14%");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(errors).toEqual([]);
    },
  );
}
