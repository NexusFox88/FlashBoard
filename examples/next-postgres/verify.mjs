import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@flash_board/client";
export async function verify(origin, config) {
  const observed = [];
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
      });
      const p = await context.newPage();
      let queries = 0;
      p.on("request", (q) => {
        if (q.method() === "POST" && q.url().endsWith("/analytics/query"))
          queries++;
      });
      const session = (name) =>
        p.waitForResponse(
          (r) =>
            r.url().endsWith("/api/viewer") &&
            r.request().postDataJSON().action === name,
        );
      const status = (input) =>
        p.evaluate(
          async (body) =>
            (
              await fetch("/api/viewer", {
                method: "POST",
                body: JSON.stringify(body),
              })
            ).status,
          input,
        );
      const check = async (total) => {
        await p.getByText(total, { exact: true }).first().waitFor();
        await p.getByRole("img").locator("svg").waitFor();
        await p
          .frameLocator("iframe")
          .getByText(new RegExp(total.slice(1).replace(",", "[,]?")))
          .first()
          .waitFor();
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      };
      await p.goto(origin);
      assert.equal(await status({ action: "iframe" }), 401);
      const read = () =>
        p.waitForRequest(
          (q) => q.method() === "POST" && q.url().endsWith("/read"),
        );
      const replay = async (promise) => {
        const q = await promise;
        const r = await fetch(q.url(), {
          method: "POST",
          headers: {
            origin: config.BI_URL,
            authorization: await q.headerValue("authorization"),
            "content-type": "application/json",
          },
          body: q.postData(),
        });
        return r.status;
      };
      const acmeFrame = read();
      const first = session("custom");
      await p.getByRole("button", { name: /Ada/ }).click();
      const viewer = await (await first).json();
      assert(!JSON.stringify(viewer).includes(config.ISSUER));
      const client = createClient({
        ...viewer,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init.headers)),
              Origin: origin,
            },
          }),
      });
      const query = { viewId: viewer.viewId, metrics: ["revenue"] };
      const run = (overrides = {}) =>
        client.queryAnalytics(viewer.dashboardId, { ...query, ...overrides });
      const denied = async (fn) => assert.rejects(fn, { status: 403 });
      console.log(width, "Checking Acme");
      await check("$4,000");
      assert.equal(queries, 1);
      assert.equal(await status({ action: "custom", tenant: "beta" }), 400);
      await p.getByRole("button", { name: "Table" }).click();
      await p.getByRole("cell", { name: "$2,600" }).waitFor();
      assert.deepEqual(await p.locator("tbody tr").allTextContents(), [
        "GB$1,400",
        "US$2,600",
      ]);
      await p.getByRole("button", { name: "Chart" }).click();
      await p.getByRole("img").locator("svg").waitFor();
      assert.equal(queries, 1);
      const catalog = await client.analyticsCatalog(viewer.dashboardId);
      assert.deepEqual(
        catalog.metrics.map((m) => m.id),
        ["revenue"],
      );
      await denied(() => run({ metrics: ["private_count"] }));
      assert.equal(Number((await run()).rows[0].revenue), 4000);
      assert.equal(await replay(acmeFrame), 200);
      const betaFrame = read();
      const second = session("custom");
      await p.getByRole("button", { name: /Ben/ }).click();
      const other = await (await second).json();
      console.log(width, "Checking Beta and revoked sessions");
      await check("$9,000");
      assert.equal(queries, 2);
      await denied(() => run());
      assert.equal(await replay(acmeFrame), 403);
      assert.equal(await replay(betaFrame), 200);
      const logout = session("logout");
      await p.getByRole("button", { name: "Sign out" }).click();
      assert((await logout).ok());
      assert.equal(await status({ action: "custom" }), 401);
      assert.equal(await replay(betaFrame), 403);
      await denied(() =>
        createClient({
          ...other,
          fetch: (url, init) =>
            fetch(url, {
              ...init,
              headers: {
                ...Object.fromEntries(new Headers(init.headers)),
                Origin: origin,
              },
            }),
        }).queryAnalytics(other.dashboardId, query),
      );
      assert.equal(await p.locator("iframe,output").count(), 0);
      observed.push({
        width,
        acme: 4000,
        beta: 9000,
        us: 2600,
        first: 1,
        rendererSwitch: 0,
        accountSwitch: 1,
        tenantOverride: 400,
        hiddenMetric: 403,
        iframeRevoked: 403,
        revoked: 403,
        logout: 403,
        signedOut: 401,
      });
      console.log(JSON.stringify(observed.at(-1)));
      await context.close();
    }
    assert.deepEqual(
      observed,
      JSON.parse(
        await (
          await import("node:fs/promises")
        ).readFile("expected.json", "utf8"),
      ),
    );
  } finally {
    await browser.close();
  }
}
