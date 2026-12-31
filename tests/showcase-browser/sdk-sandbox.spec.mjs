import { test, expect } from "@playwright/test";

for (const zh of [false, true]) {
  const prefix = zh ? "./zh/" : "./";
  test("SQLite sandbox and scoped comparison " + prefix, async ({ page }) => {
    const errors = [],
      posts = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (r.method() === "POST") posts.push(r.url());
    });
    await page.goto(prefix + "agent-friendly-embedded-bi/");
    const guide = page.locator(".bi-study");
    const sandbox = guide.locator('a[href$="/sdk-sandbox/"]');
    await expect(
      guide.locator('a[href$="/flashboard-vs-drizzle-cube/"]'),
    ).toHaveJSProperty(
      "href",
      new URL("../flashboard-vs-drizzle-cube/", page.url()).href,
    );
    const target = new URL("../sdk-sandbox/", page.url()).href;
    await sandbox.click();
    await expect(page).toHaveURL(target);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const totals = page.locator(".sb-kpis strong");
    const status = page.locator(".sb-status");
    const sql = page.locator(".sb-inspector pre");
    await expect(totals).toHaveText(["25", "3"]);
    await expect(status).toContainText(zh ? "2 条 SQL" : "2 SQL statements");
    await expect(sql).toContainText('"team_id" = ? AND "user_id" = ?');
    await expect(sql).toContainText("COUNT(DISTINCT");
    await page.locator(".sb-bars button").first().press("Enter");
    await expect(totals).toHaveText(["14", "1"]);
    await expect(sql).toContainText("SIGN_IN");
    await button("Bob · Brook").click();
    await expect(totals).toHaveText(["7", "2"]);
    await expect(sql).toContainText("[2,2]");
    await button(zh ? "尝试伪造筛选" : "Try a forged filter").click();
    await expect(status.locator("strong")).toHaveText("400");
    await expect(totals).toHaveCount(0);
    await button("Alice · Paper").click();
    await button(zh ? "204 个分类" : "204 categories").click();
    await expect(totals).toHaveText(["226", "204"]);
    await page.getByRole("searchbox").fill("absent");
    await expect(page.locator(".sb-bars button")).toHaveCount(0);
    await button(zh ? "下一页" : "Next").click();
    await expect(page.locator(".sb-bars button")).toHaveCount(4);
    await expect(sql).toContainText("OFFSET 200");
    await button(zh ? "撤销权限" : "Revoke access").click();
    await expect(status.locator("strong")).toHaveText("403");
    await expect(status).toContainText(zh ? "0 条 SQL" : "0 SQL statements");
    await expect(sql).not.toContainText("SELECT");
    await expect(page.locator(".sb-bars button")).toHaveCount(0);
    await button(zh ? "恢复权限" : "Restore access").click();
    await expect(totals).toHaveText(["226", "204"]);
    await button(zh ? "模型" : "Model").click();
    await expect(sql).toContainText("count_distinct");
    expect(posts).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator('.sb-links a[href*="flashboard-vs-"]').click();
    await expect(page.locator(".sb-sql strong")).toHaveText("25");
    await page.locator(".sb-toggle button").nth(0).click();
    await expect(page.locator(".sb-sql strong")).toHaveText("26");
    await page.locator(".sb-toggle button").nth(3).click();
    await expect(page.locator(".sb-sql strong")).toHaveText("14");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}
