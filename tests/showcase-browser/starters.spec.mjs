import { test, expect } from "@playwright/test";
test("Downloadable dashboards use the same fixtures as the live examples", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const [id, first, button, next] of [
    ["saas-revenue", "$2,620", "Pro", "$1,380"],
    ["product-analytics", "Pending", "Jan 26", "0 · 0%"],
    ["ai-usage", "$19.86", "Swift", "2,770,000 units"],
    ["customer-portal", "$4,000", "US", "2 orders"],
  ]) {
    await page.goto("./templates/" + id + "/");
    const report = page.locator("fieldset.fs-report");
    await expect(report).toContainText(first);
    await report.getByRole("button", { name: button, exact: true }).click();
    await expect(report).toContainText(next);
    if (id === "ai-usage") {
      await expect(report).toContainText(
        "2,300,000 input · 470,000 output tokens",
      );
      await expect(report).toContainText("$8.36");
    }
    await report.getByRole("button", { name: "Dark mode" }).click();
    await expect(report).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('a[href="project.tar.gz"]')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (id === "saas-revenue" || id === "ai-usage") {
      await report.locator("summary").press("Enter");
      await expect(report.locator("details table")).toContainText(
        id === "ai-usage" ? "$2.76" : "$1,540",
      );
    }
    if (id === "customer-portal") {
      await report.getByRole("button", { name: /View details/ }).press("Enter");
      const dialog = report.getByRole("dialog");
      await expect(dialog).toContainText("$1,600");
      await expect(dialog).not.toContainText("$1,400");
      await page.keyboard.press("Escape");
      await report.getByRole("button", { name: "Ben" }).click();
      await expect(report).toContainText("$9,000");
      await expect(
        report.getByRole("button", { name: "Export unavailable" }),
      ).toBeDisabled();
    }
  }
  expect(errors).toEqual([]);
});
test("Changing scopes clears filters and hides late responses", async ({
  page,
}) => {
  await page.goto("./templates/customer-portal/");
  const report = page.locator("fieldset.fs-report");
  const button = (name) => report.getByRole("button", { name, exact: true });
  await button("US").click();
  await expect(report).toContainText("$2,600");
  const delay = report.getByLabel("Pause responses");
  await delay.check();
  await button("Ben").click();
  await expect(report).toContainText("Waiting for authorized orders");
  await expect(report).not.toContainText("$2,600");
  await expect(
    report.getByRole("button", { name: /View details/ }),
  ).toHaveCount(0);
  await delay.uncheck();
  await expect(report).toContainText("$9,000");
  await button("Sign out").click();
  await expect(report).toContainText("Sign in to view orders");
  await expect(report).not.toContainText("$9,000");
  await button("Sign in").click();
  await expect(report).toContainText("$9,000");
});
