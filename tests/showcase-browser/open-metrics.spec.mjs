import { test, expect } from "@playwright/test";
test("Open metrics reconciles with the published snapshot and CSV", async ({
  page,
}) => {
  await page.goto("./open-metrics/");
  const data = await (
    await page.request.get("./open-metrics/snapshot.json")
  ).json();
  await expect(page.locator("time")).toHaveAttribute(
    "datetime",
    data.capturedAt,
  );
  await page.getByRole("button", { name: "7d", exact: true }).click();
  for (const { id, days } of data.npm) {
    await page
      .locator("aside button")
      .filter({ has: page.getByText(id.split("/")[1], { exact: true }) })
      .click();
    await expect(page.locator(".om-caption b")).toHaveText(id);
    if (days) {
      const week = days.slice(-7);
      await expect(page.locator(".om-value strong")).toHaveText(
        week.reduce((n, d) => n + d.downloads, 0).toLocaleString("en-US"),
      );
      const link = await page
        .getByText("Export CSV", { exact: false })
        .getAttribute("href");
      expect(decodeURIComponent(link.split(",")[1])).toBe(
        "date,downloads\n" +
          week.map((d) => d.day + "," + d.downloads).join("\n") +
          "\n",
      );
    } else {
      await expect(page.locator(".om-missing")).toBeVisible();
      await expect(page.locator(".om-bars")).toHaveCount(0);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
