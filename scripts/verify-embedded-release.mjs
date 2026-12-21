import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

// The client and CLI come from the clean registry installation. The host and
// renderer are on separate origins. No application source is imported here.
export async function verifyEmbeddedRelease({
  admin,
  cli,
  file,
  dir,
  browser,
  expect,
  origin,
  hostOrigin,
  connectionId,
}) {
  const validation = { identity: { tenant: "alpha" } };
  const dataset = await admin.createDataset({
    name: "Comparison review",
    connectionId,
    sql: {
      text: "SELECT occurred_at, segment, amount FROM public.comparison_sales WHERE tenant=:tenant",
      parameters: [{ name: "tenant", type: "string", source: "identity" }],
    },
    columns: ["occurred_at", "segment", "amount"],
    validation,
  });
  const policy = {
    allowedOrigins: [origin],
    identity: { [dataset.id]: validation.identity },
  };
  const query = {
    datasetId: dataset.id,
    metrics: [{ field: "amount", op: "sum", as: "revenue" }],
    filters: [{ field: "segment", op: "eq", value: "US" }],
  };
  const original = {
    title: "Live US sales",
    charts: [
      { id: "all", title: "All periods", type: "metric", y: "revenue", query },
    ],
  };
  const saved = await admin.createDashboard(original);
  const candidate = {
    title: "Compare US sales",
    charts: [
      {
        id: "trend",
        title: "Daily comparison",
        type: "line",
        x: "period",
        series: [
          { field: "revenue", label: "Current" },
          { field: "revenue__previous", label: "Previous" },
        ],
        drilldown: {
          time: { type: "timestamp", grains: [] },
          dimensions: ["segment"],
          details: {
            columns: ["occurred_at", "segment", "amount"],
            orderBy: [{ field: "occurred_at", direction: "asc" }],
          },
        },
        query: {
          ...query,
          timeDimensions: [
            { field: "occurred_at", grain: "day", as: "period" },
          ],
          comparison: {
            timeAlignment: "position",
            range: {
              field: "occurred_at",
              type: "timestamp",
              timezone: "UTC",
              range: {
                kind: "absolute",
                start: "2026-03-10",
                end: "2026-03-12",
              },
            },
            baseline: {
              kind: "absolute",
              start: "2026-02-10",
              end: "2026-02-12",
            },
          },
          orderBy: [{ field: "period", direction: "asc" }],
        },
      },
    ],
  };
  const draft = await cli([
    "drafts",
    "create",
    await file("review-draft.json", {
      name: "Add comparison",
      assets: [
        {
          kind: "dashboard",
          id: saved.id,
          definition: candidate,
          expectedVersion: (await admin.getAssetRevision("dashboard", saved.id))
            .version,
        },
      ],
    }),
  ]);
  const options = {
    expectedVersion: draft.version,
    validation: { [dataset.id]: validation },
  };
  const optionsFile = await file("review-check.json", options);
  assert.equal(
    (await cli(["drafts", "check", draft.id, optionsFile])).valid,
    true,
  );
  const output = join(dir, "review-private.json");
  const receipt = await cli([
    "drafts",
    "embed",
    draft.id,
    await file("review-policy.json", {
      ...options,
      dashboardId: saved.id,
      policy,
    }),
    output,
  ]);
  assert.equal(receipt.published, false);
  assert.ok(!receipt.token && !receipt.url);
  assert.equal((await stat(output)).mode & 0o777, 0o600);
  const review = JSON.parse(await readFile(output, "utf8"));
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  await page.goto(hostOrigin + "/health");
  // Keep the generated host origin, without its automatic live session timer.
  await page.evaluate(() => {
    document.body.replaceChildren();
    for (const id of ["live", "review"]) {
      const frame = document.createElement("iframe");
      frame.id = id;
      frame.style.cssText = "width:100%;height:900px;border:0";
      document.body.append(frame);
    }
  });
  const load = async (id, session) => {
    await page.locator("#" + id).evaluate((frame, url) => {
      frame.src = url;
    }, session.url);
    return page.frameLocator("#" + id);
  };
  const live = () => admin.createEmbed(saved.id, policy);
  const originalFrame = async (frame) => {
    await expect(
      frame.getByRole("heading", { name: original.title, exact: true }),
    ).toBeVisible();
    await expect(frame.locator(".fb-metric")).toHaveText(/^350(?:\.00)?$/);
    return Number(await frame.locator(".fb-metric").innerText());
  };
  const inspect = async (frame) => {
    await expect(
      frame.getByRole("heading", { name: candidate.title, exact: true }),
    ).toBeVisible();
    const trend = frame.locator("article");
    await expect(frame.locator("body")).not.toContainText(/99,?999/);
    await trend
      .locator('[data-series="revenue__previous"] [role="button"]')
      .first()
      .click();
    await trend.getByRole("button", { name: "View data", exact: true }).click();
    await expect(trend.locator("tbody")).toContainText("120");
    await expect(trend.locator("tbody")).toContainText("100");
    const numbers = await trend
      .locator("tbody tr")
      .first()
      .locator("td")
      .allTextContents();
    const [current, previous] = numbers.slice(-4, -2).map(Number);
    assert.equal(
      Number(numbers.at(-2)),
      current - previous,
      "G00.2 absolute change",
    );
    assert.deepEqual([current, previous], [120, 100], "G00.2 comparison cells");
    await trend.getByRole("button", { name: "US", exact: true }).click();
    await expect(trend.locator("tbody")).toContainText("120");
    await trend.getByRole("button", { name: "Previous rows" }).click();
    await expect(trend.locator("tbody")).toContainText("100");
    const download = page.waitForEvent("download");
    await trend
      .getByRole("button", { name: "Download CSV for Daily comparison" })
      .click();
    const csv = await readFile(await (await download).path(), "utf8");
    assert.match(csv, /2026-02-10/);
    assert.match(csv, /100/);
    assert.doesNotMatch(csv, /99,?999|2026-03-10/);
    const lines = csv.trim().split(/\r?\n/);
    assert.equal(lines.length, 2);
    assert.match(lines[1], /(?:^|,)"?US"?(?:,|$)/);
    assert.match(lines[1], /(?:^|,)"?100(?:\.00)?"?(?:,|$)/);
    return { current, previous };
  };
  const production = await load("live", await live());
  await originalFrame(production);
  const preview = await load("review", review);
  await expect(preview.getByText(/Draft preview.*Unpublished/)).toBeVisible();
  const comparison = await inspect(preview);
  await originalFrame(production);
  const published = await cli(["drafts", "publish", draft.id, optionsFile]);
  assert.equal(published.operation, "publish");
  // Force a new request, even when the rejected token is identical.
  await page
    .locator("#review")
    .evaluate((frame) => frame.setAttribute("src", "about:blank"));
  await expect(preview.locator("body")).toBeEmpty();
  await load("review", review);
  await expect(preview.getByText("Dashboard unavailable")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await load("live", await live());
  assert.deepEqual(await inspect(production), comparison);
  const rollback = await cli([
    "releases",
    "rollback",
    published.id,
    await file("review-rollback.json", {
      ...options,
      expectedVersion: published.version,
    }),
  ]);
  assert.equal(rollback.rollbackOf, published.id);
  await load("live", await live());
  const restoredTotal = await originalFrame(production);
  await expect(production.getByText("Daily comparison")).toHaveCount(0);
  await page.close();
  return {
    draftPreview: true,
    ...comparison,
    previousCsv: true,
    published: true,
    stalePreviewRejected: true,
    rollback: true,
    restoredTotal,
  };
}
