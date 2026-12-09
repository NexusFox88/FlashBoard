import { test as base, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { startBrowserRuntime } from "./runtime.mjs";
const runtimeFixture =
  (ttl) =>
  async ({}, use) => {
    const runtime = await startBrowserRuntime(ttl);
    try {
      await use(runtime);
    } finally {
      await runtime.dispose();
    }
  };
const test = base.extend({
  runtime: runtimeFixture(30),
  renewingRuntime: runtimeFixture(10),
});
async function openDashboard(page, runtime) {
  await page.goto(runtime.hostOrigin);
  const frame = page.frameLocator("#dashboard");
  await expect(
    frame.getByRole("heading", {
      name: "Browser verified analytics",
      exact: true,
    }),
  ).toBeVisible();
  const bar = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue by market",
      exact: true,
    }),
  });
  await expect(bar.getByRole("button", { name: "View data" })).toBeVisible();
  return { frame, bar };
}
const legend = (article, label) =>
  article.locator(".fb-legend-button").filter({ hasText: label });

test("joined iframe filters, keyboard legend, complete CSV and table paging", async ({
  page,
  runtime,
}) => {
  const { frame, bar } = await openDashboard(page, runtime);
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText("2400.00");
  const records = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Sales records", exact: true }),
  });
  await expect(records.getByText("Page 1", { exact: true })).toBeVisible();
  await records.getByRole("button", { name: /Next/ }).click();
  await expect(records.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(records.getByRole("table")).toContainText("CN");
  await frame.getByRole("textbox", { name: "Market contains" }).fill("US");
  await expect(records.getByText("Page 1", { exact: true })).toBeVisible();
  await expect(bar.getByRole("table")).toContainText("3000.00");
  await expect(bar.getByRole("table")).not.toContainText("CN");
  await legend(bar, "Total revenue").focus();
  await page.keyboard.press("Enter");
  await expect(legend(bar, "Total revenue")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(bar.locator('[data-series="total"]')).toHaveCount(0);
  await expect(bar.getByRole("table")).toContainText("3000.00");
  await legend(bar, "Large orders").click();
  await expect(bar.getByText(/All series are hidden/)).toBeVisible();
  const pending = page.waitForEvent("download");
  await bar
    .getByRole("button", { name: "Download CSV for Revenue by market" })
    .click();
  const download = await pending;
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toBe('"market","total","large"\r\n"US","3000.00","1800.00"\r\n');
  await bar.getByRole("button", { name: "Show all series" }).click();
  await expect(bar.locator("[data-series]")).toHaveCount(2);
  await frame.getByRole("button", { name: /Clear filters/ }).click();
  await expect(bar.getByRole("table")).toContainText("2400.00");
  await expect(bar.getByRole("table")).not.toContainText("99000");
  expect(runtime.containsSecret(await page.content())).toBe(false);
  expect(runtime.containsSecret(await frame.locator("body").innerHTML())).toBe(
    false,
  );
});

test("real automatic and manual renewal keep the iframe document, filters, details and legend state", async ({
  page,
  renewingRuntime: runtime,
}) => {
  let issued = 0,
    lastBearer;
  const seen = new Map();
  let observationFailed = false;
  page.on("response", async (response) => {
    try {
      if (
        response.url() === `${runtime.hostOrigin}/api/session` &&
        response.status() === 200
      ) {
        const session = await response.json();
        lastBearer =
          "Bearer " +
          new URLSearchParams(new URL(session.url).hash.slice(1)).get("token");
        issued++;
      } else if (
        response.url().includes("/charts/") &&
        response.status() === 200
      ) {
        const bearer = response.request().headers().authorization;
        const paths = seen.get(bearer) ?? new Set();
        paths.add(new URL(response.url()).pathname);
        seen.set(bearer, paths);
      }
    } catch {
      if (!page.isClosed()) observationFailed = true;
    }
  });
  const { frame, bar } = await openDashboard(page, runtime);
  await frame.getByRole("textbox", { name: "Market contains" }).fill("US");
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText("3000.00");
  await legend(bar, "Total revenue").click();
  const marker = await frame.locator("body").evaluate(() => {
    window.__flashboardBrowserMarker = crypto.randomUUID();
    return window.__flashboardBrowserMarker;
  });
  await expect
    .poll(
      () =>
        !observationFailed && issued >= 2 && seen.get(lastBearer)?.size === 3,
      { timeout: 18000 },
    )
    .toBe(true);
  await expect(
    frame.getByRole("textbox", { name: "Market contains" }),
  ).toHaveValue("US");
  await expect(legend(bar, "Total revenue")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(bar.getByRole("table")).toContainText("3000.00");
  expect(
    await frame
      .locator("body")
      .evaluate(() => window.__flashboardBrowserMarker),
  ).toBe(marker);
  // Signed expirations have second precision; ensure manual issuance gets a distinct URL.
  await page.waitForTimeout(1100);
  const before = issued;
  seen.clear();
  await page.getByRole("button", { name: "刷新会话" }).click();
  await expect
    .poll(
      () =>
        !observationFailed &&
        issued > before &&
        seen.get(lastBearer)?.size === 3,
    )
    .toBe(true);
  await expect(bar.getByRole("table")).toContainText("1800.00");
  expect(
    await frame
      .locator("body")
      .evaluate(() => window.__flashboardBrowserMarker),
  ).toBe(marker);
});

test("revoked access clears chart data and exports, then authorized host renewal recovers", async ({
  page,
  runtime,
}) => {
  const { frame, bar } = await openDashboard(page, runtime);
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText("3000.00");
  // Inject host-signing unavailability only; dashboard data/authorization use the real API and database.
  await page.route(`${runtime.hostOrigin}/api/session`, (route) =>
    route.fulfill({
      status: 502,
      contentType: "application/json",
      body: '{"error":{"code":"SESSION_UNAVAILABLE"}}',
    }),
  );
  await runtime.revoke();
  await frame.getByRole("textbox", { name: "Market contains" }).fill("US");
  await expect(bar.getByRole("alert")).toContainText("Dashboard changed");
  await expect(bar.getByRole("table")).toHaveCount(0);
  await expect(
    bar.getByRole("button", { name: "Download CSV for Revenue by market" }),
  ).toHaveCount(0);
  await page.unroute(`${runtime.hostOrigin}/api/session`);
  await page.getByRole("button", { name: "刷新会话" }).click();
  await expect(bar.getByRole("table")).toContainText("3000.00");
  await expect(bar.getByRole("table")).not.toContainText("99000");
  await expect(
    frame.getByRole("textbox", { name: "Market contains" }),
  ).toHaveValue("US");
});
