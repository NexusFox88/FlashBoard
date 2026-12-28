import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("Explore four local tools and export charts without transmitting rows", async ({
  page,
  context,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const route of [
    "playground",
    "tools/json-to-chart",
    "tools/csv-to-dashboard",
    "tools/ai-usage-dashboard",
    "tools/react-chart-generator",
  ]) {
    await page.goto("./" + route + "/");
    const editor = page.locator("[data-workbench]");
    await expect(editor.locator(".fb-plot")).toBeVisible();
    await expect(
      editor.getByRole("button", { name: "Copy sample link" }),
    ).toBeEnabled();
    if (route === "tools/ai-usage-dashboard") {
      await expect(editor.locator(".wb-totals")).toContainText("outputTokens");
      await editor.getByLabel("Filter by").selectOption("model");
      await editor
        .getByRole("combobox", { name: "Value", exact: true })
        .selectOption({ label: "Cedar" });
      await expect(editor).toContainText("12 of 24 rows");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
  const wb = page.locator("[data-workbench]");
  const button = (name) => wb.getByRole("button", { name, exact: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await button("Teal").click();
  await wb.getByLabel("Chart title").fill("Private title");
  const exampleForm = wb.locator('form[action="https://stackblitz.com/run"]');
  const sampleFiles = await exampleForm.evaluate((form) =>
    Object.fromEntries(new FormData(form)),
  );
  expect(sampleFiles["project[files][src/Report.tsx]"]).toContain(
    "@flash_board/react/chart",
  );
  expect(JSON.stringify(sampleFiles)).not.toContain("Private title");
  await button("Copy sample link").click();
  await expect(wb).toContainText("Sample link copied");
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).not.toContain("Private");
  const shared = await context.newPage();
  await shared.goto(url);
  await expect(
    shared.getByRole("button", { name: "Teal", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(shared.getByLabel("Chart title")).toHaveValue("");
  await shared.close();

  const requests = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await wb
    .getByLabel("Source data")
    .fill("region,amount,channel\nNorth,125,App\nNorth,30,Web\nSouth,95,App");
  await expect(button("Copy sample link")).toHaveCount(0);
  await expect(exampleForm).toHaveCount(0);
  await wb.getByLabel("Filter by").selectOption("channel");
  await wb
    .getByRole("combobox", { name: "Value", exact: true })
    .selectOption({ label: "App" });
  await expect(wb).toContainText("2 of 3 rows");
  await button("Show table").click();
  await expect(wb.locator("table")).toContainText("125");
  await expect(wb.locator("table")).not.toContainText("155");
  await button("Show chart").click();
  await button("Teal").click();
  await wb.getByLabel("Chart title").fill("</title><script>bad()</script>");
  const download = async (name) => {
    const pending = page.waitForEvent("download");
    await button(name).click();
    const file = await pending;
    return readFile(await file.path());
  };
  for (const ext of ["SVG", "PNG", "HTML"]) {
    await wb.getByLabel("Snapshot format").selectOption(ext);
    const bytes = await download("Save");
    if (ext === "PNG") expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    else {
      expect(bytes.toString()).not.toContain("<script>");
      if (ext === "SVG") expect(bytes.toString()).toContain("#008781");
      else expect(bytes.toString()).toContain("North");
    }
  }
  await wb.getByRole("checkbox", { name: /Built with FlashBoard/ }).check();
  expect((await download("Save")).toString()).toContain(
    "Built with FlashBoard",
  );
  const component = (await download("Download")).toString();
  expect(component).toContain("@flash_board/react/chart");
  expect(component).not.toContain("<script>");
  await button("Dashboard JSON").click();
  await wb.getByLabel("Registered dataset ID").fill("orders");
  const report = JSON.parse((await download("Download")).toString());
  expect(report.charts[0].query.datasetId).toBe("orders");
  expect(report.charts[0].query.filters).toEqual([
    { field: "channel", op: "eq", value: "App" },
  ]);
  await button("Agent").click();
  await expect(wb.locator("pre")).not.toContainText("North");
  await wb.locator("input[type=file]").setInputFiles({
    name: "usage.json",
    mimeType: "application/json",
    buffer: Buffer.from('[{"model":"Atlas","usage":{"inputTokens":456}}]'),
  });
  await expect(wb).toContainText("Total inputTokens by model");
  await wb.getByLabel("Source data").fill('{"bad":');
  await expect(wb).toContainText("Check your JSON syntax");
  await expect(wb.locator("pre")).toHaveCount(0);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});
