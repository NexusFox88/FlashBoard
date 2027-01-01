import { gunzipSync } from "node:zlib";
import { test, expect } from "@playwright/test";

for (const lang of ["en", "zh-Hans"]) {
  test(`An outsider wins the filtered Recharts ranking · ${lang}`, async ({
    page,
  }) => {
    const prefix = lang === "en" ? "" : "zh/";
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("./blog/");
    await page
      .locator(`a[href="../${prefix}recharts-platform-ranking/"]`)
      .click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const demo = page.locator(".rank-lab");
    const entries = demo.locator("ol");
    const winner = entries.last().locator("li").first();
    await expect(winner).toContainText("Mina");
    await expect(entries.first()).not.toContainText("Mina");
    await demo.getByRole("button", { name: "Video" }).click();
    await expect(winner).toContainText("Bea");
    await expect(demo.locator("figcaption")).toContainText("Noa");
    await demo
      .getByRole("button", {
        name: lang === "en" ? "All platforms" : "全部平台",
      })
      .press("Enter");
    await expect(winner).toContainText("Ari");
    await demo.getByRole("button", { name: "Forum" }).click();
    await expect(winner).toContainText("360");
    const link = page.locator("article a[download]");
    const response = await page.request.get(
      await link.evaluate((node) => node.href),
    );
    expect(response.ok()).toBeTruthy();
    // Vite preview sets Content-Encoding, so Playwright already decoded the tar.
    const data = await response.body();
    const tar =
      response.headers()["content-encoding"] === "gzip"
        ? data
        : gunzipSync(data);
    expect(tar.subarray(257, 262).toString()).toBe("ustar");
    for (const file of [
      "README.md",
      "ranking.mjs",
      "package-lock.json",
      "bearer.mjs",
    ]) {
      expect(tar.includes(file + "\0")).toBeTruthy();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    expect(errors).toEqual([]);
  });
}

test("Ranking controls wait for the script before accepting the first click", async ({
  page,
}) => {
  let release;
  const loading = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/*.js", async (route) => {
    await loading;
    await route.continue();
  });
  const controls = page.locator(".rank-pick");
  try {
    await page.goto("./recharts-platform-ranking/", { waitUntil: "commit" });
    await expect(controls).toHaveAttribute("aria-busy", "true");
    await expect(controls.locator("button:disabled")).toHaveCount(4);
    await expect(
      page.locator(".rank-lab ol").last().locator("li").first(),
    ).toContainText("Mina");
  } finally {
    release();
  }
  await controls.getByRole("button", { name: "Video" }).click();
  await expect(controls).toHaveAttribute("aria-busy", "false");
  await expect(
    page.locator(".rank-lab ol").last().locator("li").first(),
  ).toContainText("Bea");
});
