import { createClient } from "@flash_board/client";
import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { startBrowserRuntime } from "./runtime.mjs";

async function compareRenderers(
  page,
  runtime,
  session,
  response,
  chartId,
  selection,
) {
  const body = response.request().postDataJSON();
  const actual = await response.json();
  const client = createClient({
    baseUrl: runtime.apiOrigin,
    token: session.token,
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        headers: {
          ...Object.fromEntries(new Headers(init?.headers)),
          Origin: runtime.hostOrigin,
        },
      }),
  });
  const { filters, ...options } = body;
  const direct = await client.queryChart(
    runtime.dashboardId,
    chartId,
    filters,
    options,
  );
  const loaded = page.waitForResponse(
    (r) =>
      r.frame() !== page.mainFrame() &&
      r.url().endsWith("/" + chartId + "/query") &&
      r.ok() &&
      (!selection || r.request().postData()?.includes("2026-03-10")),
  );
  await page.evaluate(
    async ({ session, selection }) => {
      const { createDashboard } = await import("/embed-events.mjs");
      const frame = document.createElement("iframe");
      document.body.appendChild(frame);
      const board = createDashboard({ frame, session });
      await board.ready();
      if (selection) await board.setState(selection);
    },
    { session, selection },
  );
  const embedded = await (await loaded).json();
  for (const result of [direct, embedded]) {
    expect(result.columns).toEqual(actual.columns);
    expect(result.rows).toEqual(actual.rows);
  }
  return actual;
}
test("G06: one saved React component makes just its own authorized query", async ({
  page,
}) => {
  const runtime = await startBrowserRuntime(30);
  try {
    const issue = await runtime.orderExample();
    const session = await issue(true);
    const bundle = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "jsx",
        contents: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {MetricCard,Chart,DataTable} from "@flash_board/react";
    const root=createRoot(document.body.appendChild(document.createElement("main")));
    window.mount=({kind,...props})=>{
      const Card={MetricCard,Chart,DataTable}[kind];
      root.render(<Card {...props}/>);
    };
    window.removeView=()=>root.unmount();
  `,
      },
      bundle: true,
      platform: "browser",
      write: false,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    const code = bundle.outputFiles[0].text;
    expect(code).not.toMatch(
      /FLASHBOARD_ADMIN_TOKEN|better-sqlite3|node:fs|postgresql:\/\//,
    );
    await page.goto(runtime.hostOrigin + "/health");
    await page.addStyleTag({
      content: await readFile("packages/react/dist/styles.css", "utf8"),
    });
    await page.addScriptTag({ content: code });
    const queries = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/query")) queries.push(r.url().split("/").at(-2));
    });
    const theme = {
      mode: "dark",
      surface: "#112233",
      foreground: "#fefefe",
      font: "mono",
      radius: 13,
      spacing: 17,
      palette: ["#cc6600"],
    };
    const mount = async (kind, chartId, token = session.token) =>
      page.evaluate((props) => window.mount(props), {
        kind,
        chartId,
        theme,
        baseUrl: runtime.apiOrigin,
        dashboardId: runtime.dashboardId,
        token,
      });
    const total = page.waitForResponse(
      (r) => r.url().endsWith("/amount/query") && r.ok(),
    );
    await mount("MetricCard", "amount");
    await expect(page.locator(".fb-metric")).toContainText(/5,?400/);
    expect(queries).toEqual(["amount"]);
    await expect(page.locator("article")).toHaveCount(1);
    await mount("MetricCard", "records");
    await expect(page.getByRole("alert")).toContainText("Chart unavailable");
    expect(queries).toEqual(["amount"]);
    await mount("DataTable", "records");
    await expect(page.locator("tbody")).toContainText("US");
    expect(queries).toEqual(["amount", "records"]);
    await expect(
      page.getByRole("button", { name: /Download CSV/ }),
    ).toHaveCount(0);
    const limited = await runtime.issueViewer("alpha", { filters: true });
    await mount("DataTable", "records", limited.token);
    await expect(page.getByRole("alert")).toContainText("Chart unavailable");
    await expect(page.locator("tbody")).toHaveCount(0);
    expect(queries).toEqual(["amount", "records"]);
    await mount("Chart", "markets", limited.token);
    await expect(page.locator(".fb-plot")).toBeVisible();
    expect(queries).toEqual(["amount", "records", "markets"]);
    await expect(page.locator("article")).toHaveCSS(
      "background-color",
      "rgb(17, 34, 51)",
    );
    await expect(page.locator("article")).toHaveCSS("border-radius", "13px");
    await expect(page.locator("article")).toHaveCSS("padding-top", "17px");
    await expect(page.locator("article")).toHaveCSS(
      "color",
      "rgb(254, 254, 254)",
    );
    await expect(page.locator("article")).toHaveCSS("font-family", /monospace/);
    expect(
      await page
        .locator("article")
        .evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--fb-series-0"),
        ),
    ).toBe("#cc6600");
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.body).getPropertyValue("--fb-series-0"),
      ),
    ).toBe("");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await mount("Chart", "records", session.token);
    await expect(page.locator("tbody")).toContainText("US");
    const countBeforeSwitch = queries.length;
    await mount("Chart", "amount", limited.token);
    await expect(page.locator(".fb-metric")).toContainText(/5,?400/);
    expect(queries.slice(countBeforeSwitch)).toEqual(["amount"]);
    await page.evaluate(() => window.removeView());
    await expect(page.locator("article")).toHaveCount(0);
    const same = await compareRenderers(
      page,
      runtime,
      session,
      await total,
      "amount",
    );
    expect(Number(same.rows[0].total)).toBe(5400);
  } finally {
    await runtime.dispose();
  }
});

test("G06: signed iframe theme accepts only bounded visual tokens", async ({
  page,
}) => {
  const runtime = await startBrowserRuntime(30);
  try {
    const issue = (theme) =>
      runtime.issueViewer(
        "alpha",
        { filters: true },
        "theme-user",
        runtime.hostOrigin,
        theme,
      );
    for (const bad of [
      { accent: "url(https://bad.test)" },
      { surface: "<script>" },
      { font: "other" },
      { spacing: 1000 },
      { css: "body{}" },
      { palette: ["#fff;"] },
    ])
      await expect(issue(bad)).rejects.toThrow();
    for (const mode of ["light", "dark"]) {
      const session = await issue({
        mode,
        font: "serif",
        radius: 15,
        spacing: 12,
        accent: "#112233",
        palette: ["#7722aa"],
      });
      await page.goto(runtime.hostOrigin + "/health");
      await page.evaluate((url) => {
        const frame = document.createElement("iframe");
        frame.style.cssText = "width:100%;height:720px;border:0";
        frame.src = url;
        document.body.replaceChildren(frame);
      }, session.url);
      const frame = page.frameLocator("iframe");
      const chart = frame.locator("article").first();
      await expect(chart).toHaveCSS("border-radius", "15px");
      await expect(chart).toHaveCSS("padding-top", "12px");
      await expect(chart).toHaveCSS("font-family", /Georgia/);
      await expect(chart).toHaveCSS(
        "background-color",
        mode === "dark" ? "rgb(25, 38, 56)" : "rgb(245, 248, 251)",
      );
      await expect(chart.locator(".fb-plot")).toBeVisible();
      expect(
        await frame
          .locator("html")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      expect(
        await chart.evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--fb-series-0"),
        ),
      ).toBe("#7722aa");
    }
  } finally {
    await runtime.dispose();
  }
});

test("G06: one trend shares the host controls, keyboard exploration, retry and scoped renewal", async ({
  page,
}) => {
  test.skip(!process.env.SQL_PYTHON, "Requires SQL compiler");
  const runtime = await startBrowserRuntime(30);
  try {
    const issue = await runtime.controlledExample();
    const bundle = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "jsx",
        contents: `
  import React from "react";
  import {createRoot} from "react-dom/client";
  import {Chart,useFilters,useComparison,useDrilldown} from "@flash_board/react";
  function Host(props){
    const [viewer,setViewer]=React.useState();
    const connectViewer=React.useCallback((d,c)=>{setViewer(c);return ()=>setViewer(undefined)},[]);
    const {filters,setFilters}=useFilters(viewer);
    const {comparison,setComparison}=useComparison(viewer,"comparison-period");
    const {drill,setDrill}=useDrilldown(viewer,"comparison-trend");
    return <>
      <button onClick={()=>setFilters({market:"US"})}>US only</button>
      <button onClick={()=>setFilters({market:"NO_MATCH"})}>Empty market</button>
      <button onClick={()=>setComparison({kind:"comparison",range:{kind:"absolute",start:"2026-03-10",end:"2026-03-11"},baseline:{kind:"absolute",start:"2026-02-10",end:"2026-02-11"}})}>Single day</button>
      <button onClick={()=>setDrill(null)}>Clear path</button>
      <output>{[filters?.market,comparison?.range.kind,drill?.period].join("|")}</output>
      <Chart {...props} chartId="comparison-trend" connectViewer={connectViewer}/>
    </>;
  }
  const root=createRoot(document.body.appendChild(document.createElement("main")));
  window.mount=props=>root.render(<Host {...props}/>);
  `,
      },
      bundle: true,
      platform: "browser",
      write: false,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    await page.goto(runtime.hostOrigin + "/health");
    await page.addStyleTag({
      content: await readFile("packages/react/dist/styles.css", "utf8"),
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const queries = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/query")) queries.push(r.url().split("/").at(-2));
    });
    const mount = async (session) =>
      page.evaluate((props) => window.mount(props), {
        baseUrl: runtime.apiOrigin,
        dashboardId: runtime.dashboardId,
        token: session.token,
      });
    const key = async (name) =>
      page.getByRole("button", { name, exact: true }).press("Enter");
    await page.route(
      "**/comparison-trend/query",
      (route) =>
        route.fulfill({
          status: 503,
          json: { error: { code: "TEMPORARY_ERROR", message: "Try again" } },
        }),
      { times: 1 },
    );
    const first = await issue();
    await mount(first);
    await expect(page.getByRole("alert")).toBeVisible();
    await key("Retry query");
    await expect(page.locator(".fb-plot")).toBeVisible();
    await key("US only");
    const single = page.waitForResponse(
      (r) =>
        r.url().endsWith("/comparison-trend/query") &&
        r.ok() &&
        r.request().postData()?.includes("2026-03-10"),
    );
    await key("Single day");
    await expect(page.locator("output")).toHaveText("US|absolute|");
    await key("View data");
    await expect(page.locator("tbody").first()).toContainText("120");
    await expect(page.locator("tbody").first()).toContainText("100");
    await key("Previous rows");
    await expect(page.locator("output")).toHaveText("US|absolute|previous");
    await expect(page.locator("tbody").first()).toContainText("100");
    await mount(await issue());
    await expect(page.locator("output")).toHaveText("US|absolute|previous");
    await expect(page.locator("tbody").first()).toContainText("100");
    await key("Clear path");
    await expect(page.locator("output")).toHaveText("US|absolute|");
    await key("Empty market");
    await expect(
      page.getByText("No data matches these filters."),
    ).toBeVisible();
    expect(new Set(queries)).toEqual(new Set(["comparison-trend"]));
    const dates = (await single).request().postDataJSON().dateFilters;
    const same = await compareRenderers(
      page,
      runtime,
      first,
      await single,
      "comparison-trend",
      { version: 1, filters: { market: "US" }, dates },
    );
    expect(
      same.rows.map((r) => [Number(r.revenue), Number(r.revenue__previous)]),
    ).toEqual([[120, 100]]);
  } finally {
    await runtime.dispose();
  }
});
