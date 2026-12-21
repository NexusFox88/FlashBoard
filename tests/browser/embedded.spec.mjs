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
// Drivers preserve ISO timestamp representations in CSV. Compare exact instants
// and values, accepting both JS milliseconds/Z and Python's explicit UTC offset.
function calendarCsvRows(csv) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  expect(header).toBe('"period","total"');
  return lines.map((line) => {
    const match = /^"([^"\r\n]+)","([^"\r\n]+)"$/.exec(line);
    expect(match).not.toBeNull();
    expect(match[1]).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/);
    return [new Date(match[1]).toISOString(), match[2]];
  });
}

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

test("chart diagnostics correlate real responses, iframe notices and server runs", async ({
  page,
  runtime,
}) => {
  await page.addInitScript(() => {
    window.runtimeNotices = [];
    window.addEventListener("message", (e) => {
      if (e.data?.protocol === "flashboard.embed" && e.data.kind === "chart")
        window.runtimeNotices.push(e.data);
    });
  });
  const responses = [];
  page.on("response", (response) => {
    if (/\/charts\/[^/]+\/query$/.test(response.url()) && response.ok())
      responses.push(response);
  });
  const { frame, bar } = await openDashboard(page, runtime);
  await expect(page.locator("#query-status")).toContainText(
    "0 running · 0 failed",
  );
  await bar.getByText("Query details", { exact: true }).click();
  await expect(bar.getByLabel("Query diagnostics")).toContainText(
    /Queued \d+ ms/,
  );
  const notices = await page.evaluate(() =>
    window.runtimeNotices.filter((n) => n.status === "success"),
  );
  expect(notices.length).toBeGreaterThan(0);
  for (const notice of notices) {
    expect(notice.serverRequestId).toMatch(/^[0-9a-f-]{36}$/);
    const run = await runtime.getRun(notice.serverRequestId);
    expect(run.status).toBe("completed");
    expect(run.executionMs).toBeGreaterThanOrEqual(0);
  }
  const response = responses[0];
  const result = await response.json();
  expect(response.headers()["x-request-id"]).toBe(result.execution.requestId);
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await expect(page.locator("#query-status")).toContainText(
    "0 running · 0 failed",
  );
  await expect(bar.getByLabel("Query diagnostics")).toBeVisible();
});

test("draft preview stays unpublished and atomic publication/rollback renew the embedded graph", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!runtime.semantic, "Requires semantic authoring mode");
  const { frame, bar } = await openDashboard(page, runtime);
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.locator("tbody")).toContainText("3,000");
  const staged = await runtime.stageRelease();
  expect(Number(staged.preview.result.rows[0].total)).toBe(3000);
  expect(staged.preview.published).toBe(false);
  await expect(
    frame.getByRole("heading", {
      name: "Browser verified analytics",
      exact: true,
    }),
  ).toBeVisible();
  const previewSession = await staged.embed();
  await page.evaluate((url) => {
    const preview = document.createElement("iframe");
    preview.id = "draft-frame";
    preview.style.cssText = "width:100%;height:740px;border:0";
    preview.src = url;
    document.body.append(preview);
  }, previewSession.url);
  const candidate = page.frameLocator("#draft-frame");
  await expect(
    candidate.getByText("Draft preview · v1 · Unpublished"),
  ).toBeVisible();
  await expect(
    candidate.getByRole("heading", { name: "Released analytics", exact: true }),
  ).toBeVisible();
  const previewBar = candidate.locator("article").filter({
    has: candidate.getByRole("heading", {
      name: "Revenue by market",
      exact: true,
    }),
  });
  await previewBar.getByRole("button", { name: "View data" }).click();
  await expect(previewBar.locator("tbody")).toContainText("2,400");
  await expect(previewBar.locator("tbody")).not.toContainText("99,000");
  await candidate.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await expect(previewBar.locator("tbody")).not.toContainText("2,400");
  await expect(previewBar.locator("tbody")).toContainText("3,000");
  const renewed = await staged.embed();
  await page.locator("#draft-frame").evaluate((el, url) => {
    el.src = url;
  }, renewed.url);
  await expect(
    candidate.getByLabel(runtime.filterLabel, { exact: true }),
  ).toHaveValue("US");
  const csvDownload = page.waitForEvent("download");
  await previewBar
    .getByRole("button", {
      name: "Download CSV for Revenue by market",
      exact: true,
    })
    .click();
  const previewCsv = await readFile(await (await csvDownload).path(), "utf8");
  expect(previewCsv).toContain("3000");
  expect(previewCsv).not.toMatch(/99000|2400/);
  await expect(
    frame.getByRole("heading", {
      name: "Browser verified analytics",
      exact: true,
    }),
  ).toBeVisible();
  await candidate
    .getByText("Draft preview · v1 · Unpublished")
    .scrollIntoViewIfNeeded();
  await page
    .locator("#draft-frame")
    .screenshot({ path: testInfo.outputPath("draft-frame.png") });
  const release = await staged.publish();
  await page.locator("#draft-frame").evaluate((el, url) => {
    el.src = url;
  }, previewSession.url);
  await expect(candidate.getByText("Dashboard unavailable")).toBeVisible();
  await page.locator("#draft-frame").evaluate((el) => el.remove());
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(
    frame.getByRole("heading", { name: "Released analytics", exact: true }),
  ).toBeVisible();
  await expect(
    frame.getByLabel(runtime.filterLabel, { exact: true }),
  ).toHaveValue("US");
  await expect(bar.locator("tbody")).toContainText("3,000");
  await staged.rollback(release.id);
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(
    frame.getByRole("heading", {
      name: "Browser verified analytics",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    frame.getByLabel(runtime.filterLabel, { exact: true }),
  ).toHaveValue("US");
  await expect(bar.locator("tbody")).toContainText("3,000");
  await page.screenshot({
    path: testInfo.outputPath("release-rollback.png"),
    fullPage: true,
  });
});

test("semantic lookup dimensions retain scoped filtering, lineage, drill, CSV and renewal", async ({
  page,
  runtime,
}, testInfo) => {
  // This suite uses PostgreSQL; native and extracted routes both enforce the guard.
  const lookup = await runtime.addLookupChart();
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue by related market",
      exact: true,
    }),
  });
  await chart.getByRole("button", { name: "View data", exact: true }).click();
  await expect(chart.getByRole("table")).toContainText("3000");
  await expect(chart.getByRole("table")).toContainText("2400");
  await frame.getByLabel("Related market", { exact: true }).fill("US");
  await expect(chart.locator("tbody tr")).toHaveCount(1);
  await expect(chart.getByRole("table")).toContainText("3000");
  await expect(chart.getByRole("table")).not.toContainText("99000");
  await chart
    .getByRole("button", { name: "Explain this result", exact: true })
    .click();
  const panel = chart.getByRole("region", {
    name: "Explanation for Revenue by related market",
  });
  await expect(panel.getByLabel("Related sources")).toContainText(
    "Order markets",
  );
  await expect(panel.getByLabel("Related sources")).toContainText(
    "related_market",
  );
  const downloadPromise = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Revenue by related market" })
    .click();
  const download = await downloadPromise;
  const content = await readFile(await download.path(), "utf8");
  expect(content).toContain('"US","3000.00"');
  expect(content).not.toMatch(/99000|99700|CN/);
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(frame.getByLabel("Related market", { exact: true })).toHaveValue(
    "US",
  );
  await expect(chart.locator("tbody tr")).toHaveCount(1);
  await chart
    .getByRole("navigation", { name: "Revenue by related market exploration" })
    .getByRole("button", { name: "Source rows", exact: true })
    .click();
  await expect(chart.locator("tbody td").first()).toHaveText("1");
  await chart.getByRole("button", { name: /Next/ }).click();
  await expect(chart.locator("tbody td").first()).toHaveText("2");
  await lookup.renameTarget();
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(panel.getByLabel("Related sources")).toContainText(
    "Revised order markets",
  );
  await expect(panel.getByLabel("Related sources")).toContainText(
    "model version 2",
  );
  await lookup.restoreTarget();
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(panel.getByLabel("Related sources")).toContainText(
    "model version 3",
  );
  await expect(panel.getByLabel("Related sources")).not.toContainText(
    "Revised order markets",
  );
  await expect(frame.getByLabel("Related market", { exact: true })).toHaveValue(
    "US",
  );
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("semantic-lookup.png"),
    fullPage: true,
  });
  expect(
    await chart.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
});

test("calendar fill separates missing, NULL and zero through filtering, renewal and CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addCalendarChart();
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Daily revenue with gaps",
      exact: true,
    }),
  });
  await expect(chart.getByLabel("Calendar fill")).toBeVisible();
  await expect(chart.getByLabel("Window calculations")).toBeVisible();
  await expect(
    chart.locator('[data-series="cumulative"] [role="button"]'),
  ).toHaveCount(5);
  await expect(
    chart.locator('[data-series="revenue"] [role="button"]'),
  ).toHaveCount(3);
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await expect(
    chart.locator('[data-series="revenue"] [role="button"]'),
  ).toHaveCount(2);
  await expect(chart.locator('[data-series="revenue"] polyline')).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(
    chart.locator('[data-series="revenue"] [role="button"]'),
  ).toHaveCount(2);
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.locator("tbody tr")).toHaveCount(5);
  await expect(
    chart.locator("tbody tr").nth(1).locator("td").last(),
  ).toHaveText("true");
  await expect(
    chart.locator("tbody tr").nth(2).locator("td").nth(1),
  ).toHaveText("$0.00");
  await expect(
    chart.locator("tbody tr").nth(3).locator("td").last(),
  ).toHaveText("false");
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Daily revenue with gaps" })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain(
    '"day","revenue","orders","cumulative","average_2","day__missing"',
  );
  const cells = csv
    .trim()
    .split("\r\n")
    .slice(1)
    .map((line) => line.slice(1, -1).split('","'));
  expect(cells.map((row) => Number(row[3]))).toEqual([10, 10, 10, 10, 10]);
  expect(cells.map((row) => (row[4] === "" ? null : Number(row[4])))).toEqual([
    10,
    10,
    0,
    0,
    null,
  ]);
  expect(cells[1].slice(0, 3)).toEqual(["2026-03-02T00:00:00Z", "", "0"]);
  expect(cells[2].slice(0, 3)).toEqual(["2026-03-03T00:00:00Z", "0.00", "1"]);
  expect(cells[3].slice(0, 3)).toEqual(["2026-03-04T00:00:00Z", "", "1"]);
  expect(csv).not.toContain("99999");
  await expect(
    chart.locator("tbody tr").nth(4).locator("td").nth(3),
  ).toHaveText("$10.00");
  await chart.getByRole("button", { name: "Hide data" }).click();
  await chart.screenshot({ path: testInfo.outputPath("calendar-fill.png") });
});

test("comparison controls change windows atomically and preserve scoped renewal and export", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addComparisonCharts();
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue compared",
      exact: true,
    }),
  });
  const form = frame.getByRole("form", { name: "Revenue period date filter" });
  await expect(chart.locator(".fb-metric")).toHaveText("$230.00");
  await expect(page.locator("#calendar-status")).toHaveText(
    "Date controls: 1 active",
  );
  await page.evaluate(() => {
    window.__comparisonChanges = 0;
    window.addEventListener("message", (event) => {
      if (event.data?.kind === "calendar" && event.data?.status === "changed")
        window.__comparisonChanges++;
    });
  });
  let unmapped = 0;
  page.on("request", (request) => {
    if (request.url().includes("/charts/comparison-previous/query")) unmapped++;
  });
  await form
    .getByLabel("Revenue period compare with", { exact: true })
    .selectOption("previous_year");
  await expect(chart.getByLabel("Period comparison")).toContainText("$150.00");
  await form.getByRole("button", { name: "Apply dates" }).click();
  await expect(chart.getByLabel("Period comparison")).toContainText("$75.00");
  await expect
    .poll(() => page.evaluate(() => window.__comparisonChanges))
    .toBeGreaterThan(0);
  expect(unmapped).toBe(0);
  await form
    .getByLabel("Revenue period", { exact: true })
    .selectOption("custom");
  await form
    .getByLabel("Revenue period start date", { exact: true })
    .fill("2026-02-01");
  await form
    .getByLabel("Revenue period end date", { exact: true })
    .fill("2026-03-01");
  await form
    .getByLabel("Revenue period compare with", { exact: true })
    .selectOption("custom");
  await form
    .getByLabel("Revenue period comparison start date", { exact: true })
    .fill("2026-03-01");
  await form
    .getByLabel("Revenue period comparison end date", { exact: true })
    .fill("2026-04-01");
  await expect(chart.locator(".fb-metric")).toHaveText("$230.00");
  await form.getByRole("button", { name: "Apply dates" }).click();
  await expect(chart.locator(".fb-metric")).toHaveText("$150.00");
  await expect(chart.getByLabel("Comparison windows")).toContainText(
    "2026-02-01 to 2026-03-01",
  );
  const history = frame.getByRole("navigation", { name: "Filter history" });
  await history.getByRole("button", { name: "← Undo", exact: true }).click();
  await expect(chart.locator(".fb-metric")).toHaveText("$230.00");
  await history.getByRole("button", { name: "Redo →", exact: true }).click();
  await expect(chart.locator(".fb-metric")).toHaveText("$150.00");
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await expect(chart.locator(".fb-metric")).toHaveText("$100.00");
  await expect(chart.getByLabel("Period comparison")).toContainText("$200.00");
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(chart.locator(".fb-metric")).toHaveText("$100.00");
  await expect(
    form.getByLabel("Revenue period comparison start date", { exact: true }),
  ).toHaveValue("2026-03-01");
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Revenue compared" })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(
    csv
      .split("\r\n")[1]
      .slice(1, -1)
      .split('\",\"')
      .slice(0, 3)
      .map((v) => Number(v.replace(/^'/, ""))),
  ).toEqual([100, 200, -100]);
  expect(csv).not.toContain("99999");
  await form.screenshot({
    path: testInfo.outputPath("comparison-control.png"),
  });
  await form.getByRole("button", { name: "Reset dates" }).click();
  await expect(chart.locator(".fb-metric")).toHaveText("$200.00");
  await expect(
    form.getByLabel("Revenue period compare with", { exact: true }),
  ).toHaveValue("previous_period");
});

test("comparison drill pairs two windows, preserves scoped source rows on renewal and exports the chosen side", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addComparisonCharts();
  const { frame } = await openDashboard(page, runtime);
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  const trend = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue trend compared",
      exact: true,
    }),
  });
  await trend
    .locator('[data-series="revenue__previous"] [role="button"]')
    .first()
    .click();
  await expect(trend.getByLabel("Comparison windows")).toContainText(
    "Feb 10, 2026",
  );
  await trend.getByRole("button", { name: "View data" }).click();
  await expect(trend.locator("tbody")).toContainText("$120.00");
  await expect(trend.locator("tbody")).toContainText("$100.00");
  await trend.getByRole("button", { name: "US", exact: true }).click();
  await expect(trend.locator("tbody")).toContainText("120");
  await trend.getByRole("button", { name: "Previous rows" }).click();
  await expect(trend.locator("tbody")).toContainText("100");
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(trend.getByText(/Source rows · Previous/)).toBeVisible();
  await expect(trend.locator("tbody")).toContainText("100");
  const download = page.waitForEvent("download");
  await trend
    .getByRole("button", { name: "Download CSV for Revenue trend compared" })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain("2026-02-10");
  expect(csv).not.toMatch(/99999|2026-03-10/);
  await trend.screenshot({ path: testInfo.outputPath("comparison-drill.png") });
  await trend.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(
    trend.locator('[data-series="revenue"] [role="button"]'),
  ).toHaveCount(2);
  const lone = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Previous period only",
      exact: true,
    }),
  });
  await lone
    .locator('[data-series="revenue__previous"] [role="button"]')
    .first()
    .click();
  await expect(lone.locator("tbody")).toContainText("120");
  await expect(
    lone.getByRole("button", { name: "Current rows" }),
  ).toBeDisabled();
  await lone.getByRole("button", { name: "Previous rows" }).click();
  await expect(lone.locator("tbody")).toContainText("2026-03-10");
});

test("period comparisons retain semantic formatting, scope, filters, renewal and raw CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addComparisonCharts();
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue compared",
      exact: true,
    }),
  });
  await expect(chart.locator(".fb-metric")).toHaveText("$230.00");
  const summary = chart.getByLabel("Period comparison");
  await expect(summary).toContainText("$150.00");
  await expect(summary).toContainText("$80.00");
  await expect(summary).toContainText("53.33%");
  await expect(chart.getByLabel("Comparison windows")).toContainText(
    "2026-02-01 to 2026-03-01",
  );
  const grouped = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue by segment",
      exact: true,
    }),
  });
  await expect(legend(grouped, "Previous")).toBeVisible();
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await expect(chart.locator(".fb-metric")).toHaveText("$200.00");
  await expect(summary).toContainText("100.00%");
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(chart.locator(".fb-metric")).toHaveText("$200.00");
  await expect(summary).toContainText("100.00%");
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Revenue compared" })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain(
    '"revenue__previous","revenue__change","revenue__change_rate"',
  );
  expect(csv).toContain('"200.00","100.00","100.00","1"');
  expect(csv).not.toContain("99999");
  await chart.screenshot({ path: testInfo.outputPath("comparison.png") });
  const trend = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Revenue trend compared",
      exact: true,
    }),
  });
  await expect(
    trend.getByText("Periods paired by position.", { exact: false }),
  ).toBeVisible();
  await expect(
    trend.locator('[data-series="revenue"] [role="button"]'),
  ).toHaveCount(2);
  await expect(
    trend.locator('[data-series="revenue__previous"] [role="button"]'),
  ).toHaveCount(1);
  await expect(
    trend.locator('[data-series="revenue"] [role="button"]').first(),
  ).toHaveAttribute("aria-label", /Mar 10, 2026.*Feb 10, 2026.*\$120.00/);
  const previousOnly = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Previous period only",
      exact: true,
    }),
  });
  await expect(
    previousOnly.locator('[data-series="revenue"] [role="button"]'),
  ).toHaveCount(0);
  await expect(
    previousOnly.locator('[data-series="revenue__previous"] [role="button"]'),
  ).toHaveCount(2);
  await expect(
    previousOnly
      .locator('[data-series="revenue__previous"] [role="button"]')
      .first(),
  ).toHaveAttribute("aria-label", /No current period.*Mar 10, 2026/);
  const trendDownload = page.waitForEvent("download");
  await trend
    .getByRole("button", { name: "Download CSV for Revenue trend compared" })
    .click();
  const trendCsv = await readFile(await (await trendDownload).path(), "utf8");
  expect(trendCsv).toContain('"period","period__previous"');
  expect(trendCsv).toContain(
    '"2026-03-10T00:00:00Z","2026-02-10T00:00:00Z","120.00","100.00","20.00"',
  );
  expect(trendCsv).not.toContain("99999");
  await trend.screenshot({ path: testInfo.outputPath("comparison-trend.png") });
  await previousOnly.screenshot({
    path: testInfo.outputPath("comparison-previous-only.png"),
  });
});

test("date controls intersect fixed periods, preserve renewal, and leave unmapped charts alone", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addTimezoneChart(true, true, true);
  await page.addInitScript(() => {
    window.calendarNotices = [];
    window.addEventListener("message", (e) => {
      if (e.data?.protocol === "flashboard.embed" && e.data.kind === "calendar")
        window.calendarNotices.push(e.data);
    });
  });
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Sunday reporting weeks",
      exact: true,
    }),
  });
  const form = frame.getByRole("form", {
    name: "Reporting period date filter",
  });
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  const otherQueries = [];
  page.on("request", (r) => {
    if (
      /\/charts\/[^/]+\/query$/.test(r.url()) &&
      !r.url().endsWith("/charts/zoned/query")
    )
      otherQueries.push(r.url());
  });
  await form.getByLabel("Reporting period start date").fill("2026-03-09");
  await form.getByLabel("Reporting period end date").fill("2026-03-15");
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  const apply = page.waitForResponse(
    (r) => r.url().endsWith("/charts/zoned/query") && r.status() === 200,
  );
  await form.getByRole("button", { name: "Apply dates" }).click();
  expect((await (await apply).json()).rows.map((r) => Number(r.total))).toEqual(
    [4],
  );
  await expect(chart.locator("tbody td").nth(1)).toHaveText("4");
  expect(otherQueries).toEqual([]);
  const renewed = page.waitForResponse(
    (r) => r.url().endsWith("/charts/zoned/query") && r.status() === 200,
  );
  await page.getByRole("button", { name: "Refresh session" }).click();
  expect(
    (await (await renewed).json()).rows.map((r) => Number(r.total)),
  ).toEqual([4]);
  await expect(form.getByLabel("Reporting period start date")).toHaveValue(
    "2026-03-09",
  );
  const pending = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Sunday reporting weeks" })
    .click();
  expect(
    calendarCsvRows(await readFile(await (await pending).path(), "utf8")),
  ).toEqual([["2026-03-08T05:00:00.000Z", "4"]]);
  const notices = await page.evaluate(() => window.calendarNotices);
  expect(notices.some((e) => e.activeCount === 1)).toBe(true);
  expect(JSON.stringify(notices)).not.toMatch(
    /2026|token|tenant|reporting|rows/,
  );
  await form
    .getByRole("combobox", { name: "Reporting period", exact: true })
    .selectOption("all");
  await form.getByRole("button", { name: "Apply dates" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("6");
  await form.getByRole("button", { name: "Reset dates" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  await form.getByLabel("Reporting period end date").fill("2026-03-01");
  await form.getByRole("button", { name: "Apply dates" }).click();
  await expect(form.getByRole("alert")).toContainText("end after the start");
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  await form.getByRole("button", { name: "Reset dates" }).click();
  await expect(form.getByRole("alert")).toHaveCount(0);
  await form.screenshot({ path: testInfo.outputPath("date-control.png") });
});

test("current and rolling presets display exact service cutoffs through renewal and CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  runtime.setQueryTime("2026-03-08T07:00:00.123Z");
  await runtime.addTimezoneChart(true, true, true);
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Sunday reporting weeks",
      exact: true,
    }),
  });
  const form = frame.getByRole("form", {
    name: "Reporting period date filter",
  });
  await chart.getByRole("button", { name: "View data" }).click();
  await form.getByRole("combobox").selectOption({ label: "This week to date" });
  const applied = page.waitForResponse(
    (r) => r.url().endsWith("/charts/zoned/query") && r.status() === 200,
  );
  await form.getByRole("button", { name: "Apply dates" }).click();
  const result = await (await applied).json();
  expect(result.rows.map((r) => Number(r.total))).toEqual([2]);
  expect(result.timeRanges[0].end).toBe("2026-03-08T07:00:00.123Z");
  expect(result.timeRanges[0].rangeKind).toBe("current");
  await expect(chart.getByLabel("Applied date range")).toContainText(
    "03:00:00.123 GMT-4",
  );
  runtime.setQueryTime("2026-03-15T03:59:00.001Z");
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("6");
  await expect(form.getByRole("combobox")).toHaveValue("preset:0");
  await form.getByRole("combobox").selectOption({ label: "Last 24 hours" });
  await form.getByRole("button", { name: "Apply dates" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("4");
  await expect(chart.getByLabel("Applied date range")).toContainText(
    "23:59:00.001 GMT-4",
  );
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Sunday reporting weeks" })
    .click();
  expect(
    calendarCsvRows(await readFile(await (await download).path(), "utf8")),
  ).toEqual([["2026-03-08T05:00:00.000Z", "4"]]);
  await chart.screenshot({ path: testInfo.outputPath("current-period.png") });
});

test("calendar range remains visible and scoped through iframe renewal and CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addTimezoneChart(true, true);
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Sunday reporting weeks",
      exact: true,
    }),
  });
  await expect(chart.getByLabel("Query date range")).toHaveText(
    "2026-03-08 to 2026-03-15 (end exclusive) · America/New_York",
  );
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.locator("tbody tr")).toHaveCount(1);
  await expect(chart.locator("tbody tr td").nth(1)).toHaveText("6");
  const filtered = page.waitForResponse(
    (r) => r.url().endsWith("/charts/zoned/query") && r.status() === 200,
  );
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
  expect(
    (await (await filtered).json()).rows.map((r) => Number(r.total)),
  ).toEqual([6]);
  const renewed = page.waitForResponse(
    (r) => r.url().endsWith("/charts/zoned/query") && r.status() === 200,
  );
  await page.getByRole("button", { name: "Refresh session" }).click();
  const result = await (await renewed).json();
  expect(result.timeRange.start).toBe("2026-03-08T05:00:00Z");
  expect(result.timeRange.end).toBe("2026-03-15T04:00:00Z");
  expect(result.rows.map((r) => Number(r.total))).toEqual([6]);
  await expect(chart.getByLabel("Query date range")).toContainText(
    "2026-03-08 to 2026-03-15",
  );
  const pending = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Sunday reporting weeks" })
    .click();
  const csv = await readFile(await (await pending).path(), "utf8");
  expect(calendarCsvRows(csv)).toEqual([["2026-03-08T05:00:00.000Z", "6"]]);
  await chart.screenshot({ path: testInfo.outputPath("calendar-range.png") });
});

test("Sunday business weeks inherit the semantic calendar through iframe filters, renewal and CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addTimezoneChart(true);
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Sunday reporting weeks",
      exact: true,
    }),
  });
  await expect(chart.getByRole("button", { name: "View data" })).toBeVisible();
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.locator("table")).toContainText(
    "Mar 8, 2026, 00:00 GMT-5",
  );
  await expect(chart.locator("table")).toContainText(
    "Mar 15, 2026, 00:00 GMT-4",
  );
  await expect(chart.locator("tbody tr")).toHaveCount(3);
  await expect(
    chart.locator("tbody tr").nth(1).locator("td").nth(1),
  ).toHaveText("6");
  const filtered = page.waitForResponse(
    (response) =>
      response.url().endsWith("/charts/zoned/query") &&
      response.status() === 200,
  );
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
  expect(
    (await (await filtered).json()).rows.map((row) => Number(row.total)),
  ).toEqual([1, 6, 8]);
  await expect(chart.locator("tbody tr")).toHaveCount(3);
  const renewed = page.waitForResponse(
    (response) =>
      response.url() === `${runtime.hostOrigin}/api/session` &&
      response.status() === 200,
  );
  const queried = page.waitForResponse(
    (response) =>
      response.url().endsWith("/charts/zoned/query") &&
      response.status() === 200,
  );
  await page.getByRole("button", { name: "Refresh session" }).click();
  await renewed;
  const refreshedRows = (await (await queried).json()).rows;
  expect(refreshedRows.map((row) => Number(row.total))).toEqual([1, 6, 8]);
  await expect(chart.locator("table")).toContainText(
    "Mar 8, 2026, 00:00 GMT-5",
  );
  await expect(
    frame.getByRole("textbox", { name: runtime.filterLabel }),
  ).toHaveValue("US");
  const pending = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Sunday reporting weeks" })
    .click();
  const csv = await readFile(await (await pending).path(), "utf8");
  expect(calendarCsvRows(csv)).toEqual([
    ["2026-03-01T05:00:00.000Z", "1"],
    ["2026-03-08T05:00:00.000Z", "6"],
    ["2026-03-15T04:00:00.000Z", "8"],
  ]);
  expect(csv).not.toContain("99999");
  await chart.screenshot({
    path: testInfo.outputPath("sunday-reporting-weeks.png"),
  });
});

test("reporting timezone labels distinguish repeated hours in iframe, details and raw CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addTimezoneChart();
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "New York repeated hours",
      exact: true,
    }),
  });
  await expect(chart.locator(".fb-point").first()).toBeVisible();
  const labels = await chart
    .locator(".fb-point")
    .evaluateAll((points) =>
      points.map((p) => p.getAttribute("aria-label")).join("\n"),
    );
  expect(labels).toContain("GMT-4");
  expect(labels).toContain("GMT-5");
  expect(labels).not.toContain("99999");
  await expect(
    chart.locator(".fb-axis").filter({ hasText: "GMT-4" }),
  ).toBeVisible();
  await expect(
    chart.locator(".fb-axis").filter({ hasText: "GMT-5" }).first(),
  ).toBeVisible();
  const separated = await chart
    .locator(".fb-axis")
    .filter({ hasText: "GMT-4" })
    .evaluate(async (node) => {
      await node.ownerDocument.fonts.ready;
      const [date, time] = node.querySelectorAll("tspan");
      return [
        date.getBoundingClientRect().bottom,
        time.getBoundingClientRect().top,
      ];
    });
  expect(separated[0]).toBeLessThanOrEqual(separated[1]);
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.locator("table")).toContainText("GMT-4");
  await expect(chart.locator("table")).toContainText("GMT-5");
  await expect(
    chart.locator("tbody tr").nth(0).locator("td").nth(1),
  ).toHaveText("10");
  await expect(
    chart.locator("tbody tr").nth(1).locator("td").nth(1),
  ).toHaveText("20");
  await expect(
    chart.locator("tbody tr").nth(2).locator("td").nth(1),
  ).toHaveText("30");
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", {
      name: "Download CSV for New York repeated hours",
      exact: true,
    })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain("2026-11-01T05:00:00");
  expect(csv).toContain("2026-11-01T06:00:00");
  expect(csv).not.toContain("GMT-");
  expect(csv).not.toContain("99999");
  await chart.screenshot({
    path: testInfo.outputPath("reporting-timezone.png"),
  });
});
const money = (runtime, value) =>
  runtime.semantic
    ? {
        "2400.00": "$2,400.00",
        "3000.00": "$3,000.00",
        "1800.00": "$1,800.00",
      }[value]
    : value;

test("semantic currency and percent formats reach KPI, details and plots while CSV stays raw", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!runtime.semantic, "Requires semantic fixture");
  await runtime.addFormattingCharts();
  const { frame, bar } = await openDashboard(page, runtime);
  const total = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Formatted revenue",
      exact: true,
    }),
  });
  const share = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Large order share",
      exact: true,
    }),
  });
  await expect(total.locator(".fb-metric")).toHaveText("$5,400.00");
  await expect(share.locator(".fb-metric")).toHaveText("61.11%");
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
  await expect(total.locator(".fb-metric")).toHaveText("$3,000.00");
  await expect(share.locator(".fb-metric")).toHaveText("60.00%");
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText("$3,000.00");
  await expect(bar.locator('[data-series="total"] .fb-point')).toHaveAttribute(
    "aria-label",
    /\$3,000\.00/,
  );
  await expect(bar.locator('[data-series="total"] .fb-point title')).toHaveText(
    "Total revenue · US: $3,000.00",
  );
  const pending = page.waitForEvent("download");
  await share
    .getByRole("button", { name: "Download CSV for Large order share" })
    .click();
  const download = await pending;
  expect(await readFile(await download.path(), "utf8")).toBe(
    '"large_share"\r\n"0.6"\r\n',
  );
  await page.screenshot({
    path: testInfo.outputPath("formatted-dashboard.png"),
    fullPage: true,
  });
  await total.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("formatted-currency.png"),
    fullPage: true,
  });
});

test("joined iframe filters, keyboard legend, complete CSV and table paging", async ({
  page,
  runtime,
}) => {
  const { frame, bar } = await openDashboard(page, runtime);
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText(money(runtime, "2400.00"));
  const records = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Sales records", exact: true }),
  });
  await expect(records.getByText("Page 1", { exact: true })).toBeVisible();
  await records.getByRole("button", { name: /Next/ }).click();
  await expect(records.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(records.getByRole("table")).toContainText("CN");
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
  await expect(records.getByText("Page 1", { exact: true })).toBeVisible();
  await expect(bar.getByRole("table")).toContainText(money(runtime, "3000.00"));
  await expect(bar.getByRole("table")).not.toContainText("CN");
  await legend(bar, "Total revenue").focus();
  await page.keyboard.press("Enter");
  await expect(legend(bar, "Total revenue")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(bar.locator('[data-series="total"]')).toHaveCount(0);
  await expect(bar.getByRole("table")).toContainText(money(runtime, "3000.00"));
  await legend(bar, "Large orders").click();
  await expect(bar.getByText(/All series are hidden/)).toBeVisible();
  const pending = page.waitForEvent("download");
  await bar
    .getByRole("button", { name: "Download CSV for Revenue by market" })
    .click();
  const download = await pending;
  const csv = await readFile(await download.path(), "utf8");
  // PostgreSQL AVG retains 16 decimal places; calculated totals preserve that
  // native numeric representation instead of silently rounding exported data.
  const total = runtime.semantic ? "3000.0000000000000000" : "3000.00";
  expect(csv).toBe(`"market","total","large"\r\n"US","${total}","1800.00"\r\n`);
  await bar.getByRole("button", { name: "Show all series" }).click();
  await expect(bar.locator("[data-series]")).toHaveCount(2);
  await frame.getByRole("button", { name: /Clear filters/ }).click();
  await expect(bar.getByRole("table")).toContainText(money(runtime, "2400.00"));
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
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText(money(runtime, "3000.00"));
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
    frame.getByRole("textbox", { name: runtime.filterLabel }),
  ).toHaveValue("US");
  await expect(legend(bar, "Total revenue")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(bar.getByRole("table")).toContainText(money(runtime, "3000.00"));
  expect(
    await frame
      .locator("body")
      .evaluate(() => window.__flashboardBrowserMarker),
  ).toBe(marker);
  // Signed expirations have second precision; ensure manual issuance gets a distinct URL.
  await page.waitForTimeout(1100);
  const before = issued;
  seen.clear();
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect
    .poll(
      () =>
        !observationFailed &&
        issued > before &&
        seen.get(lastBearer)?.size === 3,
    )
    .toBe(true);
  await expect(bar.getByRole("table")).toContainText(money(runtime, "1800.00"));
  expect(
    await frame
      .locator("body")
      .evaluate(() => window.__flashboardBrowserMarker),
  ).toBe(marker);
});

for (const revocation of ["dashboard", "session"])
  test(`${revocation}: revoked access clears chart data and exports, then authorized host renewal recovers`, async ({
    page,
    runtime,
  }) => {
    const { frame, bar } = await openDashboard(page, runtime);
    await bar.getByRole("button", { name: "View data" }).click();
    await expect(bar.getByRole("table")).toContainText(
      money(runtime, "3000.00"),
    );
    // Inject host-signing unavailability only; dashboard data/authorization use the real API and database.
    await page.route(`${runtime.hostOrigin}/api/session`, (route) =>
      route.fulfill({
        status: 502,
        contentType: "application/json",
        body: '{"error":{"code":"SESSION_UNAVAILABLE"}}',
      }),
    );
    if (revocation === "dashboard") await runtime.revoke();
    else {
      const src = await page.locator("#dashboard").getAttribute("src");
      const token = new URLSearchParams(new URL(src).hash.slice(1)).get(
        "token",
      );
      const claims = JSON.parse(
        Buffer.from(token.split(".")[0], "base64url").toString(),
      );
      expect((await runtime.revokeSession(claims.sessionId)).revoked).toBe(1);
    }
    await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
    await expect(bar.getByRole("alert")).toContainText(
      "Embed session revoked or dashboard changed",
    );
    await expect(bar.getByRole("table")).toHaveCount(0);
    await expect(
      bar.getByRole("button", { name: "Download CSV for Revenue by market" }),
    ).toHaveCount(0);
    await page.unroute(`${runtime.hostOrigin}/api/session`);
    await page.getByRole("button", { name: "Refresh session" }).click();
    await expect(bar.getByRole("table")).toContainText(
      money(runtime, "3000.00"),
    );
    await expect(bar.getByRole("table")).not.toContainText("99000");
    await expect(
      frame.getByRole("textbox", { name: runtime.filterLabel }),
    ).toHaveValue("US");
  });

test("saved layout respects proportions, row starts, reading order and component width", async ({
  page,
  runtime,
}, info) => {
  const { frame, bar } = await openDashboard(page, runtime);
  const panels = frame.locator(".fb-chart-grid > article");
  const bounds = () =>
    panels.evaluateAll((items) =>
      items.map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
  const assertStack = async () => {
    const boxes = await bounds();
    for (let i = 1; i < boxes.length; i++) {
      expect(Math.abs(boxes[i].x - boxes[0].x)).toBeLessThan(1);
      expect(Math.abs(boxes[i].width - boxes[0].width)).toBeLessThan(1);
      expect(boxes[i].y).toBeGreaterThanOrEqual(
        boxes[i - 1].y + boxes[i - 1].height,
      );
    }
  };
  await expect(panels.getByRole("heading")).toHaveText([
    "Revenue by market",
    "Monthly revenue",
    "Sales records",
  ]);
  const wide = page.viewportSize().width > 1100;
  if (wide) {
    const [a, b, c] = await bounds();
    expect(Math.abs(a.y - b.y)).toBeLessThan(1);
    expect(a.width / b.width).toBeGreaterThan(1.9);
    expect(a.width / b.width).toBeLessThan(2.2);
    expect(c.width).toBeGreaterThan(a.width);
    expect(c.y).toBeGreaterThanOrEqual(
      Math.max(a.y + a.height, b.y + b.height),
    );
  } else await assertStack();
  await page.screenshot({
    path: info.outputPath("layout.png"),
    fullPage: true,
  });
  if (wide) {
    // Resize the component inside an unchanged wide iframe/viewport, not the browser.
    await frame.locator(".fb-dashboard").evaluate((element) => {
      element.style.width = "700px";
    });
    await assertStack();
    await frame.locator(".fb-dashboard").evaluate((element) => {
      element.style.width = "900px";
    });
    const [a, b] = await bounds();
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    expect(b.width).toBeGreaterThan(430); // Four columns expand to six at medium widths.
  }
  await runtime.setLayouts([
    { span: 3 },
    { span: 3, newRow: true },
    { span: 6 },
  ]);
  await page.reload();
  await expect(bar.getByRole("button", { name: "View data" })).toBeVisible();
  if (wide) {
    const [a, b, c] = await bounds();
    expect(Math.abs(a.x - b.x)).toBeLessThan(1);
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    expect(Math.abs(b.y - c.y)).toBeLessThan(1);
    expect(c.x).toBeGreaterThan(b.x);
  } else await assertStack();
  expect(
    await frame
      .locator("body")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
});

test("host stops on expired login and recovers through explicit retry", async ({
  page,
  runtime,
}) => {
  let attempts = 0;
  let loginRestored = false;
  await page.route(`${runtime.hostOrigin}/api/session`, async (route) => {
    attempts++;
    if (loginRestored) return route.continue();
    return route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { message: "private-login-diagnostic" } }),
    });
  });
  await page.goto(runtime.hostOrigin);
  await expect(page.locator("#status")).toContainText("Unable to renew.");
  await expect(
    page.getByRole("button", { name: "Refresh session" }),
  ).toBeEnabled();
  await expect(page.locator("#dashboard")).not.toHaveAttribute("src", /.+/);
  // Let the former 1-second automatic retry deadline pass, then simulate tab return.
  await page.waitForTimeout(1200);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await page.waitForTimeout(100);
  expect(attempts).toBe(1);
  await expect(page.locator("body")).not.toContainText(
    "private-login-diagnostic",
  );
  loginRestored = true;
  await page.getByRole("button", { name: "Refresh session" }).click();
  const frame = page.frameLocator("#dashboard");
  await expect(
    frame.getByRole("heading", {
      name: "Browser verified analytics",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    frame.getByRole("button", { name: "View data" }).first(),
  ).toBeVisible();
  const recovered = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Revenue by market", exact: true }),
  });
  await recovered.getByRole("button", { name: "View data" }).click();
  await expect(recovered.getByRole("table")).toContainText(
    money(runtime, "2400.00"),
  );
  expect(attempts).toBe(2);
  // A later login loss must also remove already rendered data, not just stop retries.
  loginRestored = false;
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(page.locator("#status")).toContainText("Unable to renew.");
  await expect(page.locator("#dashboard")).not.toHaveAttribute("src", /.+/);
  await expect(frame.locator("article")).toHaveCount(0);
  expect(attempts).toBe(3);
  loginRestored = true;
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(
    recovered.getByRole("button", { name: "View data" }),
  ).toBeVisible();
  expect(attempts).toBe(4);
});

test("generated host receives scoped iframe lifecycle and chart completion across filters, failures and renewal", async ({
  page,
  runtime,
}) => {
  // Deterministic same-token renewal: signing twice in one second can return
  // identical claims/signatures, but the observer channel still rotates.
  let issuedSession;
  await page.route("**/api/session", async (route) => {
    if (!issuedSession) issuedSession = await (await route.fetch()).json();
    await route.fulfill({ json: issuedSession });
  });
  await page.addInitScript(() => {
    window.embedNotices = [];
    window.addEventListener("message", (event) => {
      if (event.data?.protocol === "flashboard.embed")
        window.embedNotices.push(event.data);
    });
  });
  const { frame } = await openDashboard(page, runtime);
  await expect(page.locator("#query-status")).toContainText(
    "0 running · 0 failed",
  );
  const notices = await page.evaluate(() => window.embedNotices);
  expect(
    notices.some((e) => e.kind === "dashboard" && e.status === "loaded"),
  ).toBe(true);
  const successes = notices.filter(
    (e) => e.kind === "chart" && e.status === "success",
  );
  expect(successes.length).toBeGreaterThan(0);
  for (const event of successes)
    expect(
      notices.some(
        (e) => e.requestId === event.requestId && e.status === "loading",
      ),
    ).toBe(true);
  expect(JSON.stringify(notices)).not.toMatch(
    /token|rows|filters|revenue|tenant/,
  );
  expect(runtime.containsSecret(JSON.stringify(notices))).toBe(false);
  const firstChannel = notices[0].channel;
  await page.evaluate(() => {
    window.embedNotices = [];
  });
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("US");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.embedNotices.filter(
            (e) => e.kind === "chart" && e.status === "success",
          ).length,
      ),
    )
    .toBeGreaterThan(0);
  let fail = true;
  await page.route("**/charts/*/query", (route) =>
    fail
      ? route.fulfill({
          status: 503,
          headers: {
            "X-Request-Id": "01234567-89ab-cdef-0123-456789abcdef",
            "Access-Control-Expose-Headers": "X-Request-Id",
          },
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "DATABASE_ERROR",
              message: "Simulated unavailable source",
            },
          }),
        })
      : route.continue(),
  );
  await frame.getByRole("textbox", { name: runtime.filterLabel }).fill("CN");
  await expect(page.locator("#query-status")).not.toContainText("0 failed");
  await expect(
    frame.getByText(/Request 01234567-89ab-cdef-0123-456789abcdef/).first(),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.embedNotices.some(
        (e) =>
          e.status === "error" &&
          e.serverRequestId === "01234567-89ab-cdef-0123-456789abcdef",
      ),
    ),
  ).toBe(true);
  fail = false;
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(page.locator("#query-status")).toContainText(
    "0 running · 0 failed",
  );
  await expect(
    frame.getByRole("textbox", { name: runtime.filterLabel }),
  ).toHaveValue("CN");
  await expect
    .poll(() =>
      page.evaluate(
        (first) =>
          window.embedNotices.some(
            (e) =>
              e.channel !== first &&
              e.kind === "chart" &&
              e.status === "success",
          ),
        firstChannel,
      ),
    )
    .toBe(true);
  // An unrelated window cannot forge a renderer error for the current observer.
  const text = await page.locator("#query-status").textContent();
  await page.evaluate(() =>
    window.postMessage(
      { protocol: "flashboard.embed", version: 1, status: "error" },
      location.origin,
    ),
  );
  await expect(page.locator("#query-status")).toHaveText(text);
});

test("mapped dimension clicks filter different fields without querying unrelated charts", async ({
  page,
  runtime,
}, testInfo) => {
  await runtime.addMappedCharts();
  const requests = [];
  page.on("request", (request) => {
    if (/\/charts\/[^/]+\/query$/.test(request.url()))
      requests.push({
        chart: request.url().split("/").at(-2),
        body: request.postDataJSON(),
      });
  });
  const { frame, bar } = await openDashboard(page, runtime);
  const countries = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Country totals", exact: true }),
  });
  const trend = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Monthly revenue", exact: true }),
  });
  await expect(countries.locator(".fb-point")).toHaveCount(2);
  await expect(trend.locator('[data-series="total"] .fb-point')).toHaveCount(2);
  const before = requests.filter((r) =>
    ["trend", "records"].includes(r.chart),
  ).length;
  await bar.getByRole("button", { name: /^Total revenue, US:/ }).click();
  await expect(
    frame.getByLabel("Market selection", { exact: true }),
  ).toHaveValue("US");
  await expect(countries.locator(".fb-point")).toHaveCount(1);
  await expect(countries.locator(".fb-point")).toHaveAttribute(
    "aria-label",
    /3,000/,
  );
  expect(
    requests.filter((r) => ["trend", "records"].includes(r.chart)).length,
  ).toBe(before);
  expect(
    requests.filter((r) => r.chart === "countries").at(-1).body.filters,
  ).toEqual([{ field: "territory", op: "eq", value: "US" }]);
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(
    frame.getByLabel("Market selection", { exact: true }),
  ).toHaveValue("US");
  await expect(countries.locator(".fb-point")).toHaveCount(1);
  const download = page.waitForEvent("download");
  await countries
    .getByRole("button", { name: "Download CSV for Country totals" })
    .click();
  expect(await readFile(await (await download).path(), "utf8")).toBe(
    '"country","total"\r\n"US","3000.00"\r\n',
  );
  await frame.getByRole("button", { name: /Clear filters/ }).click();
  await expect(countries.locator(".fb-point")).toHaveCount(2);
  await countries.getByRole("button", { name: /, CN:/ }).focus();
  await page.keyboard.press("Enter");
  await expect(
    frame.getByLabel("Market selection", { exact: true }),
  ).toHaveValue("CN");
  await expect(bar.locator('[data-series="total"] .fb-point')).toHaveCount(1);
  await expect(bar.locator('[data-series="total"] .fb-point')).toHaveAttribute(
    "aria-label",
    /2,400/,
  );
  await countries.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("dimension-mapping.png"),
    fullPage: true,
  });
});

test("selection history restores mapped dimensions and dates through renewal and scoped export", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addMappedCharts();
  await runtime.addTimezoneChart(true, true, true);
  const { frame } = await openDashboard(page, runtime);
  const scope = frame.getByRole("region", { name: "Report selection" });
  const nav = frame.getByRole("navigation", { name: "Filter history" });
  const countries = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Country totals", exact: true }),
  });
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Sunday reporting weeks",
      exact: true,
    }),
  });
  const input = frame.getByLabel("Market selection", { exact: true });
  const form = frame.getByRole("form", {
    name: "Reporting period date filter",
  });
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  await expect(
    nav.getByRole("button", { name: "← Undo", exact: true }),
  ).toBeDisabled();
  await input.pressSequentially("US");
  await expect(countries.locator(".fb-point")).toHaveCount(1);
  await expect(scope.locator("summary")).toHaveText(
    "Selection history · 1 of 1",
  );
  await form.getByLabel("Reporting period start date").fill("2026-03-09");
  await form.getByLabel("Reporting period end date").fill("2026-03-15");
  await expect(scope.locator("summary")).toHaveText(
    "Selection history · 1 of 1",
  );
  await form.getByRole("button", { name: "Apply dates" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("4");
  await expect(scope.locator("summary")).toHaveText(
    "Selection history · 2 of 2",
  );
  await nav.getByRole("button", { name: "← Undo", exact: true }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  await expect(input).toHaveValue("US");
  await nav.getByRole("button", { name: "Redo →", exact: true }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("4");
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(chart.locator("tbody td").nth(1)).toHaveText("4");
  await expect(scope.locator("summary")).toHaveText(
    "Selection history · 2 of 2",
  );
  await nav.getByRole("button", { name: "Reset all", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(countries.locator(".fb-point")).toHaveCount(2);
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  await nav.getByRole("button", { name: "← Undo", exact: true }).click();
  await expect(input).toHaveValue("US");
  await expect(chart.locator("tbody td").nth(1)).toHaveText("4");
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Sunday reporting weeks" })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain(',"4"\r\n');
  expect(csv).not.toContain("99999");
  await scope.locator("summary").click();
  await expect(
    scope.getByRole("button", { name: /Reporting period: 2026-03-09/ }),
  ).toBeVisible();
  await scope.getByRole("button", { name: /Start\s*Initial view/ }).click();
  await expect(input).toHaveValue("");
  await expect(chart.locator("tbody td").nth(1)).toHaveText("2");
  await scope.getByRole("button", { name: /Market selection: US/ }).click();
  await expect(input).toHaveValue("US");
  await input.fill("CN");
  await expect(countries.locator(".fb-point")).toHaveAttribute(
    "aria-label",
    /2,400/,
  );
  await expect(
    nav.getByRole("button", { name: "Redo →", exact: true }),
  ).toBeDisabled();
  await expect(scope.locator("summary")).toHaveText(
    "Selection history · 2 of 2",
  );
  await scope.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("selection-history.png"),
    fullPage: true,
  });
});

test("declared category drill reaches scoped source rows and survives history, renewal and CSV", async ({
  page,
  runtime,
}, testInfo) => {
  await runtime.addDrillCharts();
  const { frame, bar } = await openDashboard(page, runtime);
  const nav = bar.getByRole("navigation", {
    name: "Revenue by market exploration",
  });
  const history = frame.getByRole("navigation", { name: "Filter history" });
  await bar.getByRole("button", { name: /^Total revenue, US:/ }).click();
  await expect(nav).toContainText("Select a month to view source rows.");
  await expect(
    bar.getByRole("button", { name: /^Total revenue, 2026-01:/ }),
  ).toBeVisible();
  await expect(
    frame.getByLabel(runtime.filterLabel, { exact: true }),
  ).toHaveValue("");
  await nav.getByRole("button", { name: "Source rows", exact: true }).click();
  await expect(bar.locator("tbody tr")).toHaveCount(1);
  await expect(bar.locator("tbody td").first()).toHaveText("1");
  await bar.getByRole("button", { name: /Next/ }).click();
  await expect(bar.locator("tbody td").first()).toHaveText("2");
  const download = page.waitForEvent("download");
  await bar
    .getByRole("button", { name: "Download CSV for Revenue by market" })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toBe(
    '"id","market","month","revenue"\r\n"2","US","2026-02","1800.00"\r\n',
  );
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(nav).toContainText("market = US");
  await expect(bar.locator("tbody td").first()).toHaveText("1");
  await history.getByRole("button", { name: "← Undo", exact: true }).click();
  await expect(nav).toContainText("Select a month to view source rows.");
  await history.getByRole("button", { name: "Redo →", exact: true }).click();
  await expect(bar.locator("tbody td").first()).toHaveText("1");
  await nav.getByRole("button", { name: "← Back", exact: true }).click();
  await bar.getByRole("button", { name: /^Total revenue, 2026-01:/ }).click();
  await expect(bar.locator("tbody tr")).toHaveCount(1);
  await expect(bar.locator("tbody td").last()).toHaveText("1200.00");
  await expect(bar.getByRole("button", { name: /Next/ })).toBeDisabled();
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("CN");
  await expect(
    bar.getByRole("button", { name: /^Total revenue, CN:/ }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Overview", exact: true }),
  ).toBeDisabled();
  await history.getByRole("button", { name: "← Undo", exact: true }).click();
  await expect(
    frame.getByLabel(runtime.filterLabel, { exact: true }),
  ).toHaveValue("");
  await expect(bar.locator("tbody td").last()).toHaveText("1200.00");
  await nav.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("category-drill.png"),
    fullPage: true,
  });
});

test("time bucket drill reaches categories and source rows with semantic calendar, renewal, history and CSV", async ({
  page,
  runtime,
}, testInfo) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL authoring runtime");
  await runtime.addTimeDrillChart();
  const { frame } = await openDashboard(page, runtime);
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Monthly revenue exploration",
      exact: true,
    }),
  });
  const nav = chart.getByRole("navigation", {
    name: "Monthly revenue exploration exploration",
  });
  await expect(chart.locator(".fb-point")).toHaveCount(2);
  await chart.locator(".fb-point").first().click();
  await expect(nav).toContainText("occurred_at (month)");
  await chart.getByRole("button", { name: /^revenue, US:/ }).click();
  await expect(chart.locator("tbody td").first()).toHaveText("1");
  await expect(chart.locator("tbody td").last()).toHaveText("1200.00");
  const download = page.waitForEvent("download");
  await chart
    .getByRole("button", {
      name: "Download CSV for Monthly revenue exploration",
    })
    .click();
  expect(await readFile(await (await download).path(), "utf8")).toBe(
    '"id","market","amount"\r\n"1","US","1200.00"\r\n',
  );
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(chart.locator("tbody td").last()).toHaveText("1200.00");
  const history = frame.getByRole("navigation", { name: "Filter history" });
  await history.getByRole("button", { name: "← Undo", exact: true }).click();
  await expect(
    chart.getByRole("button", { name: /^revenue, US:/ }),
  ).toBeVisible();
  await history.getByRole("button", { name: "Redo →", exact: true }).click();
  await expect(chart.locator("tbody td").last()).toHaveText("1200.00");
  await nav.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("time-drill.png"),
    fullPage: true,
  });
});

test("opt-in explanation follows scoped filters, source drilling and renewal without inventing freshness", async ({
  page,
  runtime,
}, testInfo) => {
  await runtime.addDrillCharts();
  await runtime.enableExplanations();
  const { frame, bar } = await openDashboard(page, runtime);
  await bar
    .getByRole("button", { name: "Explain this result", exact: true })
    .click();
  const panel = bar.getByRole("region", {
    name: "Explanation for Revenue by market",
  });
  await expect(panel).toContainText("Source updatedUnknown");
  await expect(panel).toContainText(
    "Query completion is not a data refresh timestamp.",
  );
  if (runtime.semantic) {
    await expect(panel).toContainText("Mean value × Orders");
    await expect(panel).toContainText("Supporting metric");
  }
  await expect(panel).not.toContainText("WITH scoped AS");
  await frame.getByLabel(runtime.filterLabel, { exact: true }).fill("US");
  await expect(panel).toContainText('market contains "US"');
  const before = await panel.locator("dd code").textContent();
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(panel.locator("dd code")).not.toHaveText(before);
  await expect(panel).toContainText('market contains "US"');
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("explanation-metrics.png"),
    fullPage: true,
  });
  await bar.getByRole("button", { name: /^Total revenue, US:/ }).click();
  await bar
    .getByRole("navigation", { name: "Revenue by market exploration" })
    .getByRole("button", { name: "Source rows", exact: true })
    .click();
  await expect(panel).toContainText("Source rows in this selection");
  await bar.getByRole("button", { name: /Next/ }).click();
  await expect(bar.locator("tbody td").first()).toHaveText("2");
  await expect(panel).toContainText("offset 1");
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("explanation.png"),
    fullPage: true,
  });
});

test("runtime grain failure hides incorrect chart data and export, then repaired grain recovers", async ({
  page,
  runtime,
}) => {
  test.skip(!runtime.semantic, "Requires semantic model mode");
  const { frame, bar } = await openDashboard(page, runtime);
  await bar.getByRole("button", { name: "View data" }).click();
  await expect(bar.getByRole("table")).toContainText(money(runtime, "3000.00"));
  await runtime.setInvalidGrain(true);
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(bar.getByRole("alert")).toContainText(
    "declared grain contains duplicate or NULL keys",
  );
  await expect(bar.getByRole("table")).toHaveCount(0);
  await expect(
    bar.getByRole("button", { name: "Download CSV for Revenue by market" }),
  ).toHaveCount(0);
  await expect(page.locator("#query-status")).toContainText(
    "1 complete · 0 running · 2 failed",
  );
  await runtime.setInvalidGrain(false);
  await page.getByRole("button", { name: "Refresh session" }).click();
  await expect(bar.getByRole("table")).toContainText(money(runtime, "3000.00"));
  await expect(bar.getByRole("alert")).toHaveCount(0);
  await expect(
    bar.getByRole("button", { name: "Download CSV for Revenue by market" }),
  ).toBeVisible();
  await expect(
    frame.getByRole("heading", {
      name: "Browser verified analytics",
      exact: true,
    }),
  ).toBeVisible();
});

test("author editor rejects a stale concurrent save and preserves the unsaved specification", async ({
  page,
  context,
  runtime,
}) => {
  test.skip(
    page.viewportSize().width < 1100,
    "The author workspace uses its desktop navigation; embedded viewing remains covered at both widths.",
  );
  if (process.env.SQL_PYTHON) await runtime.addComparisonCharts();
  const baseline = await runtime.getDefinition();
  const second = await context.newPage();
  for (const editor of [page, second]) {
    await editor.goto(runtime.apiOrigin);
    await editor
      .getByLabel("Admin token", { exact: true })
      .fill(runtime.authorToken);
    await editor.getByRole("button", { name: "Connect", exact: true }).click();
    await editor
      .getByRole("button", { name: "Browser verified analytics" })
      .click();
    await editor.getByRole("button", { name: "Edit specification" }).click();
  }
  const draft = JSON.parse(
    await page.getByLabel("Dashboard JSON", { exact: true }).inputValue(),
  );
  await page
    .getByLabel("Dashboard JSON", { exact: true })
    .fill(JSON.stringify({ ...draft, title: "First author saved" }));
  await second
    .getByLabel("Dashboard JSON", { exact: true })
    .fill(JSON.stringify({ ...draft, title: "Second author unsaved" }));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Dashboard saved" }),
  ).toBeVisible();
  await second.getByRole("button", { name: "Save changes" }).click();
  await expect(second.getByRole("alert")).toContainText("Dashboard changed");
  const saved = await runtime.getDefinition();
  expect(saved.title).toBe("First author saved");
  expect(saved.dateFilters).toEqual(baseline.dateFilters);
  expect(
    JSON.parse(
      await second.getByLabel("Dashboard JSON", { exact: true }).inputValue(),
    ).title,
  ).toBe("Second author unsaved");
  await second.close();
});

test("G01: privileges shrink without retaining stale rows or leaking an old response across logins", async ({
  page,
  runtime,
}) => {
  const finance = { filters: true, details: true, exportCsv: true };
  await page.goto(runtime.hostOrigin + "/health");
  await page.evaluate(() => {
    document.body.replaceChildren(document.createElement("iframe"));
  });
  const frame = page.frameLocator("iframe");
  const switchTo = async (tenant, permissions, login = tenant) => {
    const session = await runtime.issueViewer(tenant, permissions, login);
    const read = page.waitForResponse(
      (r) => r.url().endsWith("/read") && r.ok(),
    );
    await page.locator("iframe").evaluate((f, url) => {
      f.src = url;
    }, session.url);
    await read;
    await expect(
      frame.getByRole("heading", { name: "Browser verified analytics" }),
    ).toBeVisible();
  };
  const filter = frame.getByLabel(runtime.filterLabel, { exact: true });
  const records = frame.getByRole("heading", { name: "Sales records" });
  const csv = frame.getByRole("button", {
    name: "Download CSV for Sales records",
  });
  await switchTo("alpha", finance);
  await filter.fill("US");
  await expect(csv).toBeVisible();
  await switchTo("alpha", finance);
  await expect(filter).toHaveValue("US");
  await expect(csv).toBeVisible();
  let release, started;
  const held = new Promise((r) => (release = r));
  const intercepted = new Promise((r) => (started = r));
  await page.route(
    "**/charts/records/query",
    async (route) => {
      const response = await route.fetch();
      started();
      await held;
      await route.fulfill({ response }).catch(() => {});
    },
    { times: 1 },
  );
  try {
    await filter.fill("CN");
    await intercepted;
    await switchTo("alpha", {});
    await expect(filter).toHaveCount(0);
    await expect(records).toHaveCount(0);
    await expect(
      frame.getByRole("button", { name: /Download .*CSV/ }),
    ).toHaveCount(0);
  } finally {
    release();
  }
  await switchTo("beta", finance);
  await expect(filter).toHaveValue("");
  const table = frame
    .locator("article")
    .filter({ has: records })
    .locator("tbody");
  await expect(table).toContainText(/99,?000/);
  await expect(table).not.toContainText("CN");
  await filter.fill("US");
  await switchTo("beta", finance, "second-login");
  await expect(filter).toHaveValue("");
  await expect(table).toContainText("DE");
});

test("G02: generated parent refreshes each chart once, keeping filters without issuing a session", async ({
  runtime,
  page,
}) => {
  const { frame } = await openDashboard(page, runtime);
  const control = frame.getByLabel(runtime.filterLabel, { exact: true });
  await control.fill("US");
  await expect(
    frame
      .locator("article")
      .filter({ hasText: "Sales records" })
      .locator("tbody"),
  ).not.toContainText("CN");
  await expect(page.locator("#query-status")).toContainText(
    "3 complete · 0 running · 0 failed",
  );
  const requests = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/session" || path.endsWith("/query")) requests.push(path);
  });
  const complete = ["markets", "trend", "records"].map((id) =>
    page.waitForResponse(
      (r) => r.url().endsWith("/charts/" + id + "/query") && r.ok(),
    ),
  );
  await page.getByRole("button", { name: "Refresh data", exact: true }).click();
  await Promise.all(complete);
  await expect(page.locator("#query-status")).toContainText(
    "3 complete · 0 running · 0 failed",
  );
  await expect(control).toHaveValue("US");
  expect(requests.length).toBe(3);
  expect(new Set(requests).size).toBe(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("G02: unsigned control origin leaves a v1 host on notifications only", async ({
  page,
  runtime,
}) => {
  const session = await runtime.issueViewer("alpha", {});
  await page.goto(runtime.hostOrigin + "/health");
  await page.evaluate((url) => {
    const frame = document.createElement("iframe");
    window.notices = [];
    const channel = crypto.randomUUID();
    window.addEventListener("message", (event) => {
      if (
        event.source === frame.contentWindow &&
        event.data?.channel === channel
      )
        window.notices.push([event.data.version, event.data.status]);
    });
    const src = new URL(url);
    const params = new URLSearchParams(src.hash.slice(1));
    params.set("parentOrigin", location.origin);
    params.set("channel", channel);
    src.hash = params.toString();
    frame.src = src.href;
    document.body.replaceChildren(frame);
  }, session.url);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.notices.some(([v, status]) => v === 1 && status === "success"),
      ),
    )
    .toBe(true);
  expect(
    await page.evaluate(() => window.notices.every(([v]) => v === 1)),
  ).toBe(true);
});

const comparisonSelection = (market, n) => ({
  version: 1,
  filters: { market },
  dates: {
    "comparison-period": {
      kind: "comparison",
      range: {
        kind: "absolute",
        start: "2026-03-10",
        end: "2026-03-" + (10 + n),
      },
      baseline: {
        kind: "absolute",
        start: "2026-02-10",
        end: "2026-02-" + (10 + n),
      },
    },
  },
});
test("G03: app controls update a scoped comparison atomically and never requery the fixed KPI", async ({
  runtime,
  page,
}) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL compiler");
  const issue = await runtime.controlledExample();
  await page.goto(runtime.hostOrigin + "/health");
  const requests = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/query")) requests.push(r.url().split("/").at(-2));
  });
  await page.evaluate(
    async (session) => {
      const { createDashboard } = await import("/embed-events.mjs");
      const frame = document.createElement("iframe");
      frame.style.cssText = "width:100%;height:920px";
      document.body.replaceChildren(frame);
      window.changes = [];
      window.completions = [];
      window.board = createDashboard({ frame, session });
      board.on("stateChanged", (state) => {
        changes.push(state);
        void board.setState(state);
      });
      board.on("chart", (e) => {
        if (e.status === "success") completions.push(e.chartId);
      });
      await board.ready();
    },
    await issue(),
  );
  const frame = page.frameLocator("iframe");
  const metric = frame.locator(".fb-metric");
  const market = frame.getByLabel("Market", { exact: true });
  await expect(metric).toContainText("350");
  await page.waitForFunction(() => completions.length === 2);
  requests.length = 0;
  const patch = comparisonSelection;
  const apply = async (state, amounts) => {
    const result = page.waitForResponse(
      (r) => r.url().endsWith("/comparison-trend/query") && r.ok(),
    );
    await page.evaluate((s) => board.setState(s), state);
    const { rows } = await (await result).json();
    const sums = ["revenue", "revenue__previous"].map((k) =>
      rows.reduce((sum, row) => sum + Number(row[k] ?? 0), 0),
    );
    expect(sums).toEqual(amounts);
    await expect(market).toHaveValue(state.filters.market);
    await expect(metric).toContainText("350");
  };
  await apply(patch("US", 1), [120, 100]);
  await apply(patch("US", 2), [200, 100]);
  await apply(patch("EU", 2), [50, 100]);
  const result = await page.evaluate(async () => {
    const before = await board.getState();
    await board.setState(before);
    let error;
    try {
      await board.setState({
        version: 1,
        filters: { market: "US" },
        dates: { "comparison-period": null },
      });
    } catch (e) {
      error = [e.code, e.field];
    }
    return {
      before,
      after: await board.getState(),
      error,
      count: changes.length,
    };
  });
  expect(result.after).toEqual(result.before);
  expect(result.error).toEqual(["INVALID_STATE", "dates.comparison-period"]);
  expect(result.count).toBe(3);
  expect(requests).toEqual(Array(3).fill("comparison-trend"));
  await frame.getByRole("button", { name: /Undo/ }).click();
  await expect(market).toHaveValue("US");
  await frame.getByRole("button", { name: /Redo/ }).click();
  await expect(market).toHaveValue("EU");
  await market.fill("US");
  await expect
    .poll(() => page.evaluate(() => changes.at(-1)?.filters.market))
    .toBe("US");
  const previous = await page.evaluate(() => board.getState());
  await page.evaluate(
    async (url) => {
      board.navigate(url);
      await board.ready();
    },
    (await issue()).url,
  );
  expect(await page.evaluate(() => board.getState())).toEqual(previous);
  await page.evaluate(() => board.reset());
  await expect(market).toHaveValue("");
  await page.evaluate(
    async (url) => {
      board.navigate(url);
      await board.ready();
      changes.length = 0;
    },
    (await issue(false)).url,
  );
  const denied = await page.evaluate(async () => {
    await board.setFilters({ market: "EU" });
    return board.getState().catch((e) => e.code);
  });
  expect(denied).toBe("UNSUPPORTED_OPERATION");
  await expect(market).toHaveValue("EU");
  expect(await page.evaluate(() => changes.length)).toBe(0);
});

test("G03: React host keeps only the latest result after an inverted response order", async ({
  runtime,
  page,
}) => {
  test.skip(!process.env.SQL_PYTHON, "Requires the SQL compiler");
  const issue = await runtime.controlledExample();
  const session = await issue();
  const { build } = await import("esbuild");
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
 import React from "react";
 import {createRoot} from "react-dom/client";
 import {EmbeddedDashboard} from "@flash_board/react";
 window.mount=({baseUrl,dashboardId,token})=>{
   const connectViewer=(_,controller)=>{window.board=controller;return ()=>{window.board=null}};
   createRoot(document.body.appendChild(document.createElement("main"))).render(<EmbeddedDashboard {...{dashboardId,baseUrl,token,connectViewer}}/>);
 };
 `,
    },
    bundle: true,
    write: false,
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  await page.goto(runtime.hostOrigin + "/health");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate((options) => window.mount(options), {
    token: session.token,
    dashboardId: runtime.dashboardId,
    baseUrl: runtime.apiOrigin,
  });
  const trend = page
    .locator("article")
    .filter({ hasText: "Revenue trend compared" });
  await expect(page.locator(".fb-metric")).toContainText("350");
  await trend.getByRole("button", { name: "View data", exact: true }).click();
  await expect(trend.locator("tbody")).toBeVisible();
  const held = [];
  let count = 0;
  await page.route("**/comparison-trend/query", async (route) => {
    const index = count++;
    const response = await route.fetch();
    if (index < 2) await new Promise((resolve) => (held[index] = resolve));
    await route.fulfill({ response }).catch(() => {});
  });
  try {
    for (const [i, state] of [
      comparisonSelection("US", 2),
      comparisonSelection("EU", 1),
      comparisonSelection("US", 1),
    ].entries()) {
      await page.evaluate((patch) => board.setState(patch), state);
      if (i < 2) await expect.poll(() => !!held[i]).toBe(true);
    }
    await expect(trend.locator("tbody")).toContainText("120");
    await expect(trend.locator("tbody")).toContainText("100");
  } finally {
    held[1]?.();
    held[0]?.();
    await page.unrouteAll({ behavior: "wait" });
  }
  expect(count).toBe(3);
  await expect(trend.locator("tbody tr")).toHaveCount(1);
  await expect(trend.locator("tbody")).toContainText("120");
  expect((await page.evaluate(() => board.getState())).filters.market).toBe(
    "US",
  );
});

test("G03: generated toolbar exposes only granted controls and synchronizes both directions", async ({
  runtime,
  page,
}) => {
  await runtime.enableHostFilters();
  const { frame } = await openDashboard(page, runtime);
  const toolbar = page.getByRole("form", { name: "Application filters" });
  const control = toolbar.getByLabel(runtime.filterLabel, { exact: true });
  await expect(toolbar.locator("input")).toHaveCount(1);
  await control.fill("US");
  await toolbar.getByRole("button", { name: "Apply filters" }).click();
  const filter = frame.getByLabel(runtime.filterLabel, { exact: true });
  await expect(filter).toHaveValue("US");
  await filter.fill("CN");
  await expect(control).toHaveValue("CN");
  await toolbar.getByRole("button", { name: "Reset" }).click();
  await expect(filter).toHaveValue("");
  await expect(control).toHaveValue("");
  await expect(
    frame.getByRole("heading", { name: "Sales records" }),
  ).toHaveCount(0);
  await expect(
    frame.getByRole("button", { name: /Download .*CSV/ }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("G04: open exactly one authorized order with mouse or keyboard, then lose the grant", async ({
  page,
  runtime,
}) => {
  const issue = await runtime.orderExample();
  await page.goto(runtime.hostOrigin + "/health");
  await page.evaluate(
    async (session) => {
      const { createDashboard } = await import("/embed-events.mjs");
      const frame = document.createElement("iframe");
      frame.style.cssText = "width:100%;height:920px";
      document.body.replaceChildren(frame);
      window.actions = [];
      window.board = createDashboard({ frame, session });
      board.on("action", (event) => actions.push(event));
      await board.ready();
    },
    await issue(true),
  );
  const frame = page.frameLocator("iframe");
  const open = frame.getByRole("button", { name: "Open order 1", exact: true });
  await expect(open).toBeVisible();
  const filter = frame.getByLabel(runtime.filterLabel, { exact: true });
  const queried = page.waitForResponse(
    (r) => r.url().endsWith("/records/query") && r.ok(),
  );
  await filter.fill("US");
  await queried;
  await expect(frame.locator(".fb-metric").first()).toContainText(/3,?000/);
  await expect(open).toBeEnabled();
  const requests = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/query")) requests.push(r.method());
  });
  await open.click();
  await page.waitForFunction(() => actions.length === 1);
  await open.press("Enter");
  await page.waitForFunction(() => actions.length >= 2);
  const action = { name: "openOrder", payload: { orderId: "1" } };
  expect(await page.evaluate(() => actions)).toEqual([action, action]);
  await expect(filter).toHaveValue("US");
  expect(requests).toEqual([]);
  const info = await page.evaluate(
    (session) => {
      board.navigate(session.url);
      return board.ready();
    },
    await issue(false),
  );
  expect(info.actions).toBeUndefined();
  await expect(frame.locator(".fb-metric").first()).toContainText(/5,?400/);
  await expect(frame.getByRole("button", { name: /Open order/ })).toHaveCount(
    0,
  );
});

async function mountSavedView(page, session, bookmark) {
  return page.evaluate(
    async ({ session, bookmark }) => {
      window.board?.destroy();
      const { createDashboard } = await import("/embed-events.mjs");
      const frame = document.createElement("iframe");
      frame.style.cssText = "width:100%;height:920px";
      document.body.replaceChildren(frame);
      window.board = createDashboard({ frame, session, bookmark });
      return board.ready().then(
        () => null,
        (e) => [e.code, e.field],
      );
    },
    { session, bookmark },
  );
}

test("G05: restore previous-period detail on first query across refresh, remount and a new login", async ({
  runtime,
  page,
}) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL compiler");
  const issue = await runtime.controlledExample();
  const { default: Database } = await import("better-sqlite3");
  const { privateBookmarks } = await import(
    "../../examples/bookmarks/store.mjs"
  );
  const db = new Database(":memory:");
  const store = privateBookmarks(db);
  const actor = { tenantId: "alpha", userId: "operator" };
  try {
    await page.goto(runtime.hostOrigin + "/health");
    expect(await mountSavedView(page, await issue())).toBeNull();
    const frame = page.frameLocator("iframe");
    const trend = frame
      .locator("article")
      .filter({ hasText: "Revenue trend compared" });
    const selection = comparisonSelection("US", 2);
    const initial = page.waitForResponse(
      (r) =>
        r.url().endsWith("/comparison-trend/query") &&
        r.request().postData()?.includes("2026-03-10"),
    );
    await page.evaluate((s) => board.setState(s), selection);
    await initial;
    await trend
      .locator('[data-series="revenue__previous"] [role="button"]')
      .first()
      .click();
    await trend.getByRole("button", { name: "View data" }).click();
    await trend.getByRole("button", { name: "US", exact: true }).click();
    await trend.getByRole("button", { name: "Previous rows" }).click();
    await expect(trend.locator("tbody")).toContainText("100");
    const saved = await page.evaluate(() => board.getBookmark());
    expect(saved.state.drills["comparison-trend"].period).toBe("previous");
    expect(JSON.stringify(saved)).not.toMatch(
      /token|identity|rowFilters|SELECT |99999|revenue__previous/,
    );
    const ref = store.save(actor, runtime.dashboardId, saved);
    await page.evaluate(
      (ref) => history.pushState(null, "", "?view=" + ref),
      ref,
    );
    const queries = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/comparison-trend/query"))
        queries.push(r.postDataJSON());
    });
    for (const how of ["refresh", "remount", "new-login"]) {
      if (how === "refresh") await page.reload();
      if (how === "new-login") {
        const revoked = await runtime.revokeLogin("synthetic-control-user");
        expect(revoked.revoked).toBeGreaterThan(0);
        expect(store.load(null, runtime.dashboardId, ref)).toBeNull();
        const rejected = page.waitForResponse((r) =>
          r.url().endsWith("/comparison-trend/query"),
        );
        await page.evaluate(() => board.refresh());
        expect([401, 403]).toContain((await rejected).status());
        await expect(trend.getByRole("alert")).toBeVisible();
        await page.goto(runtime.hostOrigin + "/health?view=" + ref);
      }
      const url = new URL(page.url());
      expect(url.search).toBe("?view=" + ref);
      queries.length = 0;
      const bookmark = store.load(
        actor,
        runtime.dashboardId,
        url.searchParams.get("view"),
      );
      const session = await issue(
        true,
        how === "new-login" ? "other-login" : undefined,
      );
      expect(await mountSavedView(page, session, bookmark)).toBeNull();
      await expect(trend.getByText(/Source rows · Previous/)).toBeVisible();
      await expect(trend.locator("tbody")).toContainText("100");
      await expect(frame.locator(".fb-metric")).toContainText("350");
      expect(queries).toHaveLength(1);
      expect(queries[0].drill.period).toBe("previous");
      expect(queries[0].filters).toContainEqual({
        field: "market",
        op: "eq",
        value: "US",
      });
      expect(queries[0].dateFilters).toEqual(selection.dates);
      expect(await page.evaluate(() => board.getBookmark())).toEqual(saved);
    }
    queries.length = 0;
    expect(await mountSavedView(page, await issue(false), saved)).toEqual([
      "BOOKMARK_INVALID",
      "bookmark.permissions",
    ]);
    await expect(frame.getByRole("alert")).toContainText(
      "Saved view unavailable",
    );
    expect(
      await mountSavedView(page, await issue(), {
        ...saved,
        fingerprint: "0".repeat(64),
      }),
    ).toEqual(["BOOKMARK_INVALID", "bookmark.fingerprint"]);
    expect(queries).toHaveLength(0);
    expect(await mountSavedView(page, await issue())).toBeNull();
    await expect(frame.getByLabel("Market", { exact: true })).toHaveValue("");
  } finally {
    db.close();
  }
});

test("G05: returning from an order restores US and 3000 without querying all markets", async ({
  runtime,
  page,
}) => {
  const issue = await runtime.orderExample();
  await page.goto(runtime.hostOrigin + "/health");
  expect(await mountSavedView(page, await issue(true))).toBeNull();
  const frame = page.frameLocator("iframe");
  await page.evaluate(() => board.setFilters({ market: "US" }));
  await expect(frame.locator(".fb-metric")).toContainText(/3,?000/);
  const saved = await page.evaluate(() => board.getBookmark());
  await page.evaluate(() =>
    board.on("action", (e) =>
      history.pushState(null, "", "/orders/" + e.payload.orderId),
    ),
  );
  await frame
    .getByRole("button", { name: "Open order 1", exact: true })
    .click();
  await expect(page).toHaveURL(runtime.hostOrigin + "/orders/1");
  await page.evaluate(() => {
    document.querySelector("iframe").remove();
    board.destroy();
    history.back();
  });
  await expect(page).toHaveURL(runtime.hostOrigin + "/health");
  const queries = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/amount/query")) queries.push(r.postDataJSON());
  });
  expect(await mountSavedView(page, await issue(true), saved)).toBeNull();
  await expect(frame.locator(".fb-metric")).toContainText(/3,?000/);
  expect(queries).toHaveLength(1);
  expect(queries[0].filters[0].value).toBe("US");
});

test("G05: relative bookmarks recompute the prior full month while absolute dates stay fixed", async ({
  page,
  runtime,
}) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL compiler");
  const issue = await runtime.controlledExample();
  await page.goto(runtime.hostOrigin + "/health");
  await mountSavedView(page, await issue());
  await page.evaluate(() => board.setFilters({ market: "US" }));
  const relative = await page.evaluate(() => board.getBookmark());
  expect(relative.state.dates["comparison-period"].range.kind).toBe("relative");
  await page.evaluate((s) => board.setState(s), comparisonSelection("US", 2));
  const absolute = await page.evaluate(() => board.getBookmark());
  for (const [clock, saved, total] of [
    ["2026-04-15T12:00:00Z", relative, 200],
    ["2026-03-15T12:00:00Z", relative, 100],
    ["2026-03-15T12:00:00Z", absolute, 200],
  ]) {
    runtime.setQueryTime(clock);
    const session = await issue();
    await page.evaluate(() => board.destroy());
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/comparison-trend/query") && r.ok(),
    );
    expect(await mountSavedView(page, session, saved)).toBeNull();
    const { rows } = await (await response).json();
    expect(rows.reduce((sum, row) => sum + Number(row.revenue ?? 0), 0)).toBe(
      total,
    );
  }
});
