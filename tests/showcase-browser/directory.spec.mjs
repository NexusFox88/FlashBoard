import { test, expect } from "@playwright/test";
test("home links to the local editor and the agent setup", async ({ page }) => {
  await page.goto("./");
  await page.locator(".hero").getByText("Try playground").click();
  await expect(
    page.locator("[data-workbench=playground] svg.fb-plot"),
  ).toBeVisible();
  await page.goBack();
  await page.locator(".hero").getByText("Build with your agent").click();
  await expect(page).toHaveURL(/#agent$/);
  await expect(page.locator("#agent")).toContainText("npx skills add");
});
test("six usage integrations keep the invoice separate when switching fixtures", async ({
  page,
}) => {
  for (const name of [
    "vercel-ai-sdk",
    "langfuse",
    "litellm",
    "supabase",
    "clerk",
    "stripe",
  ]) {
    await page.goto("./integrations/" + name + "/");
    const report = page.locator(".bill:visible");
    await expect(report.locator("strong")).toHaveText([
      "$11.50",
      "$11.25",
      "$11.75",
      "$49.00",
    ]);
    await page.getByText("Paper Supply", { exact: true }).first().click();
    await expect(report.locator("strong")).toHaveText([
      "$5.00",
      "$4.75",
      "$5.00",
      "$19.00",
    ]);
    await expect(report.locator("summary")).toContainText(
      "1 gateway attempt · 1 accepted step",
    );
    await expect(report.locator("table")).not.toContainText("Swift");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
});
test("media assets load with expected dimensions and playback length", async ({
  page,
}) => {
  await page.goto("./media/");
  const measurements = await page.evaluate(async () => {
    const images = Array.from(
      document.querySelectorAll("figure img, a[download][href$='-share.jpg']"),
      (el) => el.src || el.href,
    );
    for (const url of images) {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (
        (url.endsWith("-share.jpg") ? "1200x630" : "1440x960") !==
        img.naturalWidth + "x" + img.naturalHeight
      )
        throw Error(url);
    }
    return Array.from(document.querySelectorAll("video"), (el) => el.src);
  });
  expect(measurements).toHaveLength(15);
  for (const [n, url] of measurements.entries()) {
    const response = await page.request.get(url);
    expect(response.ok()).toBeTruthy();
    // Chromium builds on Linux may omit H.264. Read the MP4 movie
    // header so this check measures the published file on every platform.
    const bytes = await response.body();
    const mvhd = bytes.indexOf("mvhd");
    expect(mvhd).toBeGreaterThan(0);
    const extended = bytes[mvhd + 4] === 1;
    const scale = mvhd + (extended ? 24 : 16);
    const ticks = extended
      ? Number(bytes.readBigUInt64BE(scale + 4))
      : bytes.readUInt32BE(scale + 4);
    const duration = ticks / bytes.readUInt32BE(scale);
    expect(duration).toBeGreaterThanOrEqual(n === 0 ? 45 : n < 9 ? 10 : 20);
    expect(duration).toBeLessThanOrEqual(n === 0 ? 60.1 : n < 9 ? 20 : 40);
  }
});
