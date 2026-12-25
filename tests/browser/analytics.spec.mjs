import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { startBrowserRuntime } from "./runtime.mjs";

test("G07: same authorized numbers in React, ECharts, table and comparison drill", async ({
  page,
}) => {
  if (process.env.DATA_EXECUTOR === "upstream") test.slow();
  test.skip(
    !process.env.BROWSER_ECHARTS || !process.env.SQL_PYTHON,
    "Install examples/analytics and enable BROWSER_ECHARTS and the SQL compiler",
  );
  const runtime = await startBrowserRuntime(60);
  try {
    const issue = await runtime.controlledExample(true);
    const viewId = (await runtime.getDefinition()).permissions.analytics.viewId;
    const bundle = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "jsx",
        contents: `
   import React from "react";
   import {createClient} from "@flash_board/client";
   import {createRoot} from "react-dom/client";
   import {Panel} from "./examples/analytics/Panel.tsx";
   const root=createRoot(document.body.appendChild(document.createElement("main")));
   window.mount=props=>root.render(<Panel key={props.viewId} {...props}/>);
   window.compared=async ({baseUrl,token,dashboardId},{range,baseline,filters})=>{
     const client=createClient({baseUrl,token});
     const result=await client.queryChart(dashboardId,"comparison-trend",filters,{
       dateFilters:{"comparison-period":{kind:"comparison",range,baseline}}
     });
     const row=result.rows[0];
     return ["revenue","revenue__previous","revenue__change","revenue__change_rate"].map(field=>Number(row[field]));
   };
   window.saved=async ({baseUrl,token,dashboardId})=>{
      const client=createClient({baseUrl,token});
      const total=await client.queryChart(dashboardId,"all");
      const groups=await client.queryChart(dashboardId,"markets");
      return [Number(total.rows[0].revenue), Object.fromEntries(groups.rows.map(row=>[row.market,Number(row.revenue)]))];
   };
  `,
      },
      bundle: true,
      write: false,
      platform: "browser",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
    });
    await page.goto(runtime.hostOrigin + "/health");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const requests = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/analytics/query") && r.method() === "POST")
        requests.push(r.postDataJSON());
    });
    const render = async (session) =>
      page.evaluate((props) => window.mount(props), {
        baseUrl: runtime.apiOrigin,
        token: session.token,
        dashboardId: runtime.dashboardId,
        viewId,
      });
    const first = await issue();
    await render(first);
    const kpi = page.locator("output");
    await expect(kpi).toHaveText(
      /120(?:\.0+)? \/ 100(?:\.0+)? \/ 20(?:\.0+)? \/ 20%/,
    );
    await expect(page.locator("svg")).toBeVisible();
    await page.locator("summary").click();
    await expect(page.locator("details")).toContainText("Revenue · sum");
    expect(requests.length).toBe(2);
    expect(
      await page.evaluate(
        ([props, query]) => window.compared(props, query),
        [
          {
            baseUrl: runtime.apiOrigin,
            token: first.token,
            dashboardId: runtime.dashboardId,
          },
          requests.find((q) => q.filters?.length),
        ],
      ),
    ).toEqual([120, 100, 20, 0.2]);
    await page.getByRole("button", { name: "Show table" }).click();
    await expect(page.locator("tbody")).toContainText("120");
    await expect(page.locator("tbody")).not.toContainText("99999");
    expect(requests.length).toBe(2);
    await page.getByRole("button", { name: "EU", exact: true }).press("Enter");
    await expect(kpi).toHaveText(
      /50(?:\.0+)? \/ 100(?:\.0+)? \/ -50(?:\.0+)? \/ -50%/,
    );
    expect(requests.length).toBe(3);
    await render(await issue());
    await expect(kpi).toHaveText(/-50%/);
    await expect.poll(() => requests.length).toBe(5);
    expect(requests[4].dimensions ? requests[3] : requests[4]).toEqual(
      requests[2],
    );
    await page.getByRole("button", { name: "Show chart" }).click();
    await expect(page.locator("svg")).toBeVisible();
    expect(requests.length).toBe(5);
    const second = await runtime.marketExample();
    const props = {
      baseUrl: runtime.apiOrigin,
      token: second.token,
      dashboardId: runtime.dashboardId,
      viewId: (await runtime.getDefinition()).permissions.analytics.viewId,
      comparison: false,
    };
    const [total, groups] = await page.evaluate(
      (props) => window.saved(props),
      props,
    );
    expect([total, groups]).toEqual([5400, { US: 3000, CN: 2400 }]);
    await page.evaluate((props) => window.mount(props), props);
    await expect(kpi).toHaveText(/^5400(?:\.0+)?$/);
    await expect(page.locator("svg")).toBeVisible();
    await page.getByRole("button", { name: "Show table" }).click();
    expect(requests.length).toBe(7);
    for (const [market, amount] of Object.entries(groups)) {
      const row = page.getByRole("row").filter({ hasText: market });
      expect(Number(await row.locator("td").last().innerText())).toBe(amount);
      await page
        .getByRole("button", { name: market, exact: true })
        .press("Enter");
      await expect(page.getByRole("heading")).toHaveText(market + " revenue");
      expect(Number(await kpi.innerText())).toBe(amount);
    }
    await page.getByRole("button", { name: "All markets" }).click();
    await expect(kpi).toHaveText(/^5400(?:\.0+)?$/);
    expect(requests.at(-1)).toEqual(
      requests[5].dimensions ? requests[6] : requests[5],
    );
  } finally {
    await runtime.dispose();
  }
});
