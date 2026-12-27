import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@flash_board/client";
export async function verify(origin, config, countReads, secrets) {
  const observed = [];
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
      });
      const p = await context.newPage();
      p.setDefaultTimeout(30000);
      // No iframe in this phase. Count service reads on the actual fixture.
      let queries = 0;
      const inspections = [];
      const pending = new Set();
      const inspected = new Set();
      let leaks = 0;
      assert.equal(secrets.length, 7);
      assert(secrets.every(Boolean));
      // Observe responses without proxying cookies or changing browser requests.
      p.on("response", (response) => {
        const url = new URL(response.url()),
          request = response.request();
        const kind = request.resourceType();
        if (
          url.origin !== origin ||
          !["document", "script", "fetch", "xhr"].includes(kind)
        )
          return;
        // Both modes share the same Next.js bundles. Inspect each static URL once.
        if (kind === "script" && inspected.has(url.pathname)) return;
        inspected.add(kind);
        inspected.add(url.pathname);
        pending.add(response);
        inspections.push(
          (async () => {
            const payload = [
              request.url(),
              JSON.stringify(request.headers()),
              request.postData() ?? "",
              JSON.stringify(response.headers()),
            ];
            if (response.status() !== 204 && response.status() !== 304)
              payload.push(await response.text());
            if (secrets.some((s) => payload.some((str) => str.includes(s))))
              leaks++;
          })()
            .finally(() => pending.delete(response))
            .then(
              () => true,
              () => false,
            ),
        );
      });
      async function checkTraffic() {
        let timeout;
        try {
          const results = await Promise.race([
            Promise.all(inspections.splice(0)),
            new Promise((_, reject) => {
              timeout = setTimeout(() => {
                console.log(
                  "Pending resources",
                  Array.from(pending, (r) => [
                    r.status(),
                    r.request().resourceType(),
                  ]),
                );
                reject(Error("Inspection timed out"));
              }, 15000);
            }),
          ]);
          assert(
            results.length > 0 && results.every(Boolean),
            "Host traffic unavailable",
          );
          for (const key of ["document", "script", "/api/viewer"])
            assert(inspected.has(key), key);
          inspected.delete("/api/viewer");
          assert.equal(leaks, 0, "Server-only value in host traffic");
        } finally {
          clearTimeout(timeout);
        }
      }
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
        p.evaluate(async (body) => {
          const response = await fetch("/api/viewer", {
            method: "POST",
            body: JSON.stringify(body),
          });
          await response.text();
          return response.status;
        }, input);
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
      await p.goto(origin + "/?view=headless");
      const baseline = await countReads();
      await p.getByRole("button", { name: /Ada/ }).click();
      await p.getByRole("img").locator("svg").waitFor();
      assert.equal(await p.locator("iframe").count(), 0);
      const loaded = await countReads();
      assert.equal(
        loaded - baseline,
        1,
        "Expected one PostgreSQL revenue aggregation",
      );
      for (let i = 0; i < 3; i++) {
        await p.getByRole("button", { name: /View as table/ }).click();
        await p.getByRole("cell", { name: "$2,600" }).waitFor();
        await p.getByRole("button", { name: /View as chart/ }).click();
        await p.getByRole("img").locator("svg").waitFor();
      }
      for (let i = 0; i < 3; i++) {
        await p.getByRole("button", { name: "Recharts", exact: true }).click();
        await p.locator('[data-library="recharts"] svg').first().waitFor();
        await p.getByRole("button", { name: /View as table/ }).click();
        await p.getByRole("cell", { name: "$2,600" }).waitFor();
        await p.getByRole("button", { name: "ECharts", exact: true }).click();
        await p.getByRole("img").locator("svg").waitFor();
      }
      const switched = await countReads();
      assert.equal(switched - loaded, 0);
      assert.equal(queries, 1);
      const market = p.getByRole("combobox", { name: "Chart market" });
      await market.selectOption("US");
      await p.getByText("$2,600", { exact: true }).first().waitFor();
      const filtered = await countReads();
      assert.equal(filtered - switched, 1);
      assert.equal(queries, 2);
      const toggle = p.getByRole("button", { name: /View as table/ });
      await toggle.focus();
      await p.keyboard.press("Enter");
      await p.getByRole("cell", { name: "$2,600" }).waitFor();
      assert.deepEqual(await p.locator("tbody tr").allTextContents(), [
        "US$2,600",
      ]);
      assert.equal(await countReads(), filtered);
      assert.equal(queries, 2);
      await p.getByRole("button", { name: /Ben/ }).click();
      await p.getByText("$9,000", { exact: true }).waitFor();
      const changed = await countReads();
      assert.equal(changed - filtered, 1);
      assert.equal(queries, 3);
      assert.equal(await market.inputValue(), "");
      assert.equal(await p.getByRole("table").count(), 0);
      assert.equal(await p.getByText("$2,600", { exact: true }).count(), 0);
      await p.getByRole("button", { name: "Sign out" }).click();
      await p.getByText(/Choose an account/).waitFor();
      await checkTraffic();
      queries = 0;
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
            authorization: q.headers().authorization,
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
      await p.getByRole("button", { name: /View as table/ }).click();
      await p.getByRole("cell", { name: "$2,600" }).waitFor();
      assert.deepEqual(await p.locator("tbody tr").allTextContents(), [
        "GB$1,400",
        "US$2,600",
      ]);
      await p.getByRole("button", { name: /View as chart/ }).click();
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
      console.log(width, "Beta rendered");
      assert.equal(queries, 2);
      await denied(() => run());
      assert.equal(await replay(acmeFrame), 403);
      assert.equal(await replay(betaFrame), 200);
      console.log(width, "Replay denied");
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
      console.log(width, "Signed out");
      await checkTraffic();
      observed.push({
        postgresInitial: loaded - baseline,
        postgresToggle: switched - loaded,
        postgresAccount: changed - filtered,
        postgresFilter: filtered - switched,
        browserSecretMatches: leaks,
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
    // Inject bad responses only after measuring the real, unmodified requests.
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/?view=headless");
    const choose = () => page.getByRole("button", { name: /Ada/ }).click();
    // Intercept only the final, already authorized response. The browser still
    // sends its own Origin and the real viewer credential to the service.
    await page.evaluate(() => {
      const network = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        if (!String(url).endsWith("/analytics/query"))
          return network(url, init);
        const mode = document.body.dataset.fixture;
        if (mode === "hold") {
          document.body.dataset.filter = "pending";
          return new Promise((_, reject) => {
            init.signal.addEventListener(
              "abort",
              () => {
                document.body.dataset.filter = "aborted";
                reject(init.signal.reason);
              },
              { once: true },
            );
          });
        }
        const response = await network(url, init);
        if (!response.ok || !mode) return response;
        document.body.dataset.received = mode;
        if (mode === "denied") return Response.json({}, { status: 403 });
        return Response.json({
          ...(await response.json()),
          ...JSON.parse(mode),
        });
      };
    });
    for (const patch of [
      { truncated: true },
      { columns: ["country"] },
      { rows: [{ country: "GB", revenue: null }], rowCount: 1 },
      "denied",
      { rows: [], rowCount: 0 },
    ]) {
      const mode = typeof patch === "string" ? patch : JSON.stringify(patch);
      await page.evaluate((value) => {
        document.body.dataset.fixture = value;
      }, mode);
      await choose();
      await page.waitForFunction(
        (value) => document.body.dataset.received === value,
        mode,
      );
      if (Array.isArray(patch.rows) && patch.rows.length === 0) {
        await page.getByText("No orders match this market.").waitFor();
      } else
        await page
          .getByText("Report unavailable or incomplete.", { exact: false })
          .waitFor();
      assert.equal(await page.locator("output,iframe").count(), 0);
    }
    await page.evaluate(() => {
      delete document.body.dataset.fixture;
    });
    await choose();
    await page.getByText("$4,000", { exact: true }).first().waitFor();
    await page.evaluate(() => {
      document.body.dataset.fixture = "hold";
    });
    await page.getByRole("combobox").selectOption("US");
    await page.locator('body[data-filter="pending"]').waitFor();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.locator('body[data-filter="aborted"]').waitFor();
    await page.getByText("Choose an account to view its orders.").waitFor();
    assert.equal(await page.locator("output,iframe").count(), 0);
    console.log(
      "Incomplete, denied and empty results, retry and cancellation verified.",
    );
    await page.close();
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
