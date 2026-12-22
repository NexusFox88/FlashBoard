import assert from "node:assert/strict";
import { copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";

// The example and all imports resolve inside the newly installed consumer.
export async function verifyReactInstall({
  dir,
  run,
  browser,
  expect,
  admin,
  dataset,
  validation,
  origin,
  hostOrigin,
}) {
  const app = join(dir, "app.tsx");
  await copyFile("examples/react-chart/app.tsx", app);
  await run(
    process.execPath,
    [
      resolve("node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--jsx",
      "react-jsx",
      "--strict",
      "--target",
      "ES2022",
      "--module",
      "ESNext",
      "--moduleResolution",
      "Bundler",
      "--skipLibCheck",
      app,
    ],
    { cwd: dir },
  );
  const built = await build({
    stdin: {
      loader: "jsx",
      resolveDir: dir,
      contents: `
 import {createRoot} from "react-dom/client";
 import {SalesTrend} from "./app";
 import {MetricCard} from "@flash_board/react";
 const root=createRoot(document.body.appendChild(document.createElement("main")));
 window.mount=({card,...props})=>root.render(card?<MetricCard {...props} chartId="amount"/>:<SalesTrend {...props}/>);
 `,
    },
    bundle: true,
    platform: "browser",
    jsx: "automatic",
    write: false,
    outdir: join(dir, "out"),
    define: { "process.env.NODE_ENV": '"production"' },
  });
  for (const file of built.outputFiles)
    assert.doesNotMatch(
      file.text,
      /FLASHBOARD_ADMIN_TOKEN|better-sqlite3|node:fs|postgresql:\/\/|WITH scoped AS/i,
    );
  const metrics = [{ field: "revenue", op: "sum", as: "total" }];
  const query = {
    datasetId: dataset.id,
    parameters: validation.values,
    metrics,
  };
  const permissions = { filters: true, stateControls: ["market"] };
  const { id } = await admin.createDashboard({
    title: "Customer overview",
    permissions,
    filters: [
      {
        field: "market",
        label: "Market",
        type: "text",
        targets: [{ chartId: "markets", field: "country" }],
      },
    ],
    charts: [
      { id: "amount", type: "metric", title: "Total", y: "total", query },
      {
        id: "markets",
        type: "bar",
        title: "By market",
        x: "country",
        y: "total",
        query: { ...query, dimensions: ["country"] },
      },
    ],
  });
  const results = [];
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
    });
    try {
      const { token } = await admin.createEmbed(id, {
        allowedOrigins: [hostOrigin],
        permissions,
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
        identity: { [dataset.id]: validation.identity },
      });
      await page.goto(hostOrigin + "/health");
      await page.addStyleTag({
        content: built.outputFiles.find((f) => f.path.endsWith(".css")).text,
      });
      await page.addScriptTag({
        content: built.outputFiles.find((f) => f.path.endsWith(".js")).text,
      });
      const requests = [];
      page.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/query"))
          requests.push(r.url().split("/").at(-2));
      });
      const mount = (card) =>
        page.evaluate((props) => window.mount(props), {
          baseUrl: origin,
          dashboardId: id,
          token,
          card,
        });
      await mount(true);
      await expect(page.locator(".fb-metric")).toContainText(/5,?400/);
      assert.deepEqual(requests, ["amount"]);
      const next = () =>
        page
          .waitForResponse((r) => r.url().endsWith("/markets/query") && r.ok())
          .then((r) => r.json());
      const markets = next();
      await mount(false);
      const rows = (await markets).rows;
      assert.deepEqual(rows.map((r) => Number(r.total)).sort(), [2400, 3000]);
      await expect(page.locator(".fb-single")).toHaveCSS("--fb-radius", "12px");
      const filter = next();
      await page.getByRole("button", { name: "US orders" }).click();
      const selected = (await filter).rows;
      assert.equal(selected.length, 1);
      assert.equal(Number(selected[0].total), 3000);
      await expect(page.locator("article")).toHaveCount(1);
      assert.deepEqual(requests, ["amount", "markets", "markets"]);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      results.push({
        width,
        initialQueries: 1,
        total: 5400,
        filtered: 3000,
        theme: true,
      });
    } finally {
      await page.close();
    }
  }
  return { typecheck: true, productionBundle: true, results };
}
