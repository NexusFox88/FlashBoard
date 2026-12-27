import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
async function audit(page, id) {
  await page.addScriptTag({ path: axe });
  const issues = await page.evaluate(async () =>
    (
      await window.axe.run(document.querySelector("main"), {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      })
    ).violations.map((v) => [v.id, v.nodes[0].target]),
  );
  expect.soft(issues, id).toEqual([]);
}
test("registry catalog filters, keyboard, source copies and optional Viewer link", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./components/");
  const cards = page.locator(".lib-list a");
  await expect(cards).toHaveCount(19);
  await audit(page, "catalog");
  await page
    .getByRole("button", { name: "Charts", exact: true })
    .press("Enter");
  await expect(cards).toHaveCount(3);
  await page.getByRole("searchbox").fill("time");
  await expect(cards).toHaveCount(1);
  await cards.first().press("Enter");
  await expect(page.locator(".lib-demo details")).toBeVisible();
  await page.evaluate(() => {
    window.signals = [];
    window.addEventListener("flashboard:catalog", (e) =>
      window.signals.push(e.detail.action),
    );
  });
  await page.locator(".lib-demo summary").press("Enter");
  await expect(page.locator(".lib-demo table")).toBeVisible();
  await page.getByRole("button", { name: "time-series.tsx" }).press("Enter");
  await page.locator(".lib-tabs .lib-copy").press("Enter");
  await expect(page.locator(".lib-tabs .lib-copy")).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await page.locator("pre:visible code").textContent(),
  );
  await page.locator("a[href$='#connect-a-viewer']").evaluate((el) => {
    el.addEventListener("click", (e) => e.preventDefault());
    el.click();
  });
  expect(await page.evaluate(() => window.signals)).toEqual([
    "source",
    "viewer-guide",
  ]);
  await page.goto("./components/drilldown-drawer/");
  const open = page.getByRole("button", { name: /View details/ });
  await open.press("Enter");
  await expect(page.getByRole("dialog").getByRole("table")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await page.getByLabel("Example state").selectOption("Null");
  await expect(page.locator(".lib-demo button")).toBeDisabled();
});
test("registry previews render local state and respect the host theme", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (["xhr", "fetch", "websocket", "ping"].includes(r.resourceType()))
      errors.push(r.resourceType());
  });
  const items = (await (await page.request.get("./r/registry.json")).json())
    .items;
  expect(items.length).toBe(19);
  for (const { name: id } of items) {
    await page.goto("./components/" + id + "/");
    const demo = page.locator(".lib-demo");
    await expect(demo.locator("section,.fb-result").first()).toBeVisible();
    await audit(page, id);
    await page.getByRole("button", { name: "Dark mode" }).press("Enter");
    await expect(page.locator(".lib-canvas")).toHaveAttribute(
      "data-dark",
      "true",
    );
    if (info.project.name === "mobile")
      await page.setViewportSize({ width: 320, height: 740 });
    await audit(page, id + " dark");
    const pick = page.getByLabel("Example state");
    for (const state of [
      "Sample",
      "Zero",
      "Null",
      "Empty",
      "Loading",
      "Error",
    ]) {
      await pick.selectOption(state);
      await expect(demo).not.toBeEmpty();
      expect
        .soft(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
          id + " " + state,
        )
        .toBe(0);
    }
    await demo.getByRole("button", { name: "Retry" }).press("Enter");
    await expect(pick).toHaveValue("Sample");
    if (info.project.name === "mobile")
      await page.setViewportSize({ width: 390, height: 844 });
  }
  expect(errors).toEqual([]);
});
test("registry controls apply valid dates, expose changes and keep restricted operations closed", async ({
  page,
}) => {
  const demo = page.locator(".lib-demo");
  await page.goto("./components/date-range/");
  await demo.getByLabel("From").fill("2026-02-01");
  await expect(demo.getByRole("button")).toBeDisabled();
  await demo.getByLabel("Through").fill("2026-02-28");
  await demo.getByRole("button").press("Enter");
  await expect(demo.locator("output")).toContainText("2026-02-01");
  await page.goto("./components/comparison-picker/");
  const year = demo.getByRole("button", { name: "Last year" });
  await year.press("Space");
  await expect(year).toHaveAttribute("aria-pressed", "true");
  await page.goto("./components/dimension-filter/");
  await demo.locator("select").selectOption("GB");
  await expect(demo.locator("select")).toHaveValue("GB");
  await page.goto("./components/metric-explanation/");
  await demo.locator("summary").press("Enter");
  await expect(demo.locator("p")).toContainText("refunds");
  await page.getByLabel("Example state").selectOption("Null");
  await expect(demo.locator("button")).toBeDisabled();
  await page.goto("./components/csv-export/");
  await demo.locator("button").press("Enter");
  await expect(demo.getByRole("status")).toContainText("Export failed");
  await page.getByLabel("Example state").selectOption("Null");
  await expect(demo.locator("button")).toBeDisabled();
  await page.goto("./components/result-switch/");
  await demo.getByRole("button", { name: /View as table/ }).press("Enter");
  await expect(demo.getByRole("table")).toBeVisible();
  await page.goto("./components/cohort/");
  await expect(demo).toContainText("50%");
  await expect(demo).toContainText("Pending");
  await page.goto("./components/funnel/");
  await expect(demo).toContainText("25%");
});
