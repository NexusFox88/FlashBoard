import assert from "node:assert/strict";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

export async function verifyAnalyticsInstall({
  dir,
  browser,
  expect,
  admin,
  connectionId,
  origin,
  hostOrigin,
  createClient,
}) {
  await copyFile("examples/analytics/Panel.tsx", join(dir, "Panel.tsx"));
  const bundle = await build({
    stdin: {
      loader: "jsx",
      resolveDir: dir,
      contents: `
 import {createRoot} from "react-dom/client";
 import {Panel} from "./Panel";
 const root=createRoot(document.body.appendChild(document.createElement("main")));
 window.mount=props=>root.render(<Panel key={props.viewId} {...props}/>);
 `,
    },
    bundle: true,
    platform: "browser",
    jsx: "automatic",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  async function model(comparison) {
    const name = comparison ? "Comparison" : "Markets";
    const validation = { identity: { tenant: "alpha" } };
    const dataset = await admin.createDataset({
      name,
      connectionId,
      sql: {
        text: comparison
          ? "SELECT occurred_at,amount,segment AS market,tenant AS tenant_id FROM public.comparison_sales WHERE tenant=:tenant"
          : "SELECT id,revenue AS amount,country AS market,tenant_id FROM public.sales WHERE tenant_id=:tenant",
        parameters: [{ name: "tenant", type: "string", source: "identity" }],
      },
      columns: [
        comparison ? "occurred_at" : "id",
        "market",
        "amount",
        "tenant_id",
      ],
      validation,
    });
    const view = await admin.createSemanticView({
      name,
      datasetId: dataset.id,
      grain: {
        kind: "rows",
        keys: comparison ? ["occurred_at", "market", "tenant_id"] : ["id"],
      },
      dimensions: [
        { field: "market", type: "string", label: "Market" },
        { field: "tenant_id", type: "string", label: "Private" },
        ...(comparison
          ? [{ field: "occurred_at", type: "timestamp", label: "Time" }]
          : []),
      ],
      ...(comparison
        ? { time: { field: "occurred_at", timezone: "UTC", grains: ["day"] } }
        : {}),
      metrics: [
        {
          kind: "aggregate",
          id: "revenue",
          label: "Revenue",
          op: "sum",
          field: "amount",
        },
      ],
    });
    const analytics = {
      viewId: view.id,
      metrics: ["revenue"],
      dimensions: ["market"],
      filters: comparison ? ["market", "occurred_at"] : ["market"],
      grains: comparison ? ["day"] : [],
    };
    const permissions = { filters: true, explain: true, comparison, analytics };
    const query = {
      datasetId: dataset.id,
      semantic: { viewId: view.id, metrics: ["revenue"] },
    };
    const { id } = await admin.createDashboard({
      title: name,
      permissions,
      charts: [{ id: "all", title: name, type: "metric", y: "revenue", query }],
    });
    const { token } = await admin.createEmbed(id, {
      allowedOrigins: [hostOrigin],
      permissions,
      identity: { [dataset.id]: validation.identity },
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    });
    const client = createClient({
      baseUrl: origin,
      token,
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init.headers)),
            Origin: hostOrigin,
          },
        }),
    });
    const catalog = await client.analyticsCatalog(id);
    assert.deepEqual(
      catalog.metrics.map((m) => m.id),
      ["revenue"],
    );
    assert.doesNotMatch(JSON.stringify(catalog), /tenant_id|Private/);
    await assert.rejects(
      client.queryAnalytics(id, {
        ...query.semantic,
        dimensions: ["tenant_id"],
      }),
      { status: 403 },
    );
    if (!comparison)
      assert.equal(
        Number((await client.queryChart(id, "all")).rows[0].revenue),
        5400,
      );
    return {
      dashboardId: id,
      token,
      baseUrl: origin,
      viewId: view.id,
      comparison,
    };
  }
  const a = await model(true),
    b = await model(false),
    results = [];
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
    });
    try {
      await page.goto(hostOrigin + "/health");
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      let count = 0;
      page.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/analytics/query"))
          count++;
      });
      const kpi = page.locator("output");
      await page.evaluate((props) => window.mount(props), a);
      await expect(kpi).toHaveText(
        /120(?:\.0+)? \/ 100(?:\.0+)? \/ 20(?:\.0+)? \/ 20%/,
      );
      await expect(page.locator("svg")).toBeVisible();
      await page.getByRole("button", { name: "Show table" }).click();
      await expect(page.locator("tbody")).toContainText("120");
      assert.equal(count, 2);
      await page.evaluate((props) => window.mount(props), b);
      await expect(kpi).toHaveText(/^5400(?:\.0+)?$/);
      await expect(page.locator("svg")).toBeVisible();
      await page.getByRole("button", { name: "Show table" }).click();
      await expect(page.locator("tbody")).toContainText("3000");
      assert.equal(count, 4);
      for (const [label, total] of [
        ["US", 3000],
        ["CN", 2400],
        ["All markets", 5400],
      ]) {
        await page
          .getByRole("button", { name: label, exact: true })
          .press("Enter");
        await expect(kpi).toHaveText(new RegExp("^" + total + "(?:[.]0+)?$"));
      }
      results.push({
        width,
        comparison: [120, 100, 20, 0.2],
        markets: [5400, 3000, 2400, 5400],
        rendererSwitchQueries: 0,
      });
    } finally {
      await page.close();
    }
  }
  return { hiddenDimensionDenied: true, results };
}
