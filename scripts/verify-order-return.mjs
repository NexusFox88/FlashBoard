import assert from "node:assert/strict";
import { copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { findOrder } from "../examples/order-link/host.mjs";

// Use the installed schema and generated host. The test host owns both lookups.
export async function verifyOrderReturn({
  admin,
  browser,
  expect,
  dir,
  origin,
  hostOrigin,
  dataset,
  validation,
}) {
  const store = join(dir, "store.mjs");
  await copyFile(resolve("examples/bookmarks/store.mjs"), store);
  const { privateBookmarks } = await import(pathToFileURL(store).href);
  const permissions = {
    filters: true,
    stateControls: ["country"],
    details: true,
    actions: ["openOrder"],
  };
  const query = { datasetId: dataset.id, parameters: validation.values };
  const { id } = await admin.createDashboard({
    title: "Order return",
    permissions,
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [
      {
        id: "amount",
        title: "Total",
        type: "metric",
        y: "total",
        query: {
          ...query,
          metrics: [{ field: "revenue", op: "sum", as: "total" }],
        },
      },
      {
        id: "orders",
        title: "Orders",
        type: "table",
        query: {
          ...query,
          dimensions: ["id", "country"],
          orderBy: [{ field: "id", direction: "asc" }],
        },
        action: { name: "openOrder", field: "id" },
      },
    ],
  });
  const viewer = { tenantId: "alpha", userId: "buyer" };
  const db = new DatabaseSync(":memory:");
  const views = privateBookmarks(db);
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const results = [];
  try {
    assert.equal((await findOrder(pool, viewer, "6")).status, 404);
    for (const width of [1340, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.goto(hostOrigin + "/health");
      await page.route(hostOrigin + "/order-link.mjs", (r) =>
        r.fulfill({
          path: resolve("examples/order-link/host.mjs"),
          contentType: "text/javascript",
        }),
      );
      const mount = async (bookmark, grant = permissions) => {
        const { url, expiresAt } = await admin.createEmbed(id, {
          controlOrigin: hostOrigin,
          allowedOrigins: [origin],
          permissions: grant,
          rowFilters: [
            { field: "tenant_id", op: "eq", value: viewer.tenantId },
          ],
          identity: { [dataset.id]: validation.identity },
        });
        return page.evaluate(
          async ({ session, bookmark }) => {
            window.board?.destroy();
            const { createDashboard } = await import("/embed-events.mjs");
            const frame = document.createElement("iframe");
            frame.style.cssText = "width:100%;height:860px";
            document.body.replaceChildren(frame);
            window.board = createDashboard({ frame, session, bookmark });
            return board.ready().then(
              () => null,
              (e) => e.code,
            );
          },
          { session: { url, expiresAt }, bookmark },
        );
      };
      assert.equal(await mount(), null);
      const frame = page.frameLocator("iframe");
      await page.evaluate(() => board.setFilters({ country: "US" }));
      await expect(frame.locator(".fb-metric")).toContainText(/3,?000/);
      const saved = await page.evaluate(() => board.getBookmark());
      const ref = views.save(viewer, id, saved);
      for (const denied of [
        null,
        { ...viewer, userId: "other" },
        { ...viewer, tenantId: "beta" },
      ])
        assert.equal(views.load(denied, id, ref), null);
      // Route authorized order reads through the host, never an iframe-provided URL.
      await page.route(hostOrigin + "/api/orders/*", async (route) => {
        const result = await findOrder(
          pool,
          viewer,
          new URL(route.request().url()).pathname.split("/").pop(),
        );
        await route.fulfill({
          status: result.status,
          json: result.order ?? null,
        });
      });
      await page.evaluate(async (ref) => {
        history.replaceState(null, "", "/health?view=" + ref);
        const { attachOrderLink } = await import("/order-link.mjs");
        window.detach = attachOrderLink(board, {
          readOrder: async (id) =>
            (await fetch("/api/orders/" + encodeURIComponent(id))).json(),
          onDenied: () => {
            throw Error("Unexpected order denial");
          },
          navigate: (path) => history.pushState(null, "", path),
        });
      }, ref);
      await frame
        .getByRole("button", { name: "Open order 1", exact: true })
        .click();
      await expect(page).toHaveURL(hostOrigin + "/orders/1");
      await page.evaluate(() => {
        detach();
        document.querySelector("iframe").remove();
        board.destroy();
        history.back();
      });
      await expect(page).toHaveURL(hostOrigin + "/health?view=" + ref);
      const reads = [];
      page.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/query"))
          reads.push(r.postDataJSON());
      });
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        reads.length = 0;
        const record = views.load(
          viewer,
          id,
          new URL(page.url()).searchParams.get("view"),
        );
        assert.deepEqual(record, saved);
        assert.equal(await mount(record), null);
        await expect(frame.locator(".fb-metric")).toContainText(/3,?000/);
        await expect(
          frame.getByRole("button", { name: "Open order 1", exact: true }),
        ).toBeVisible();
        assert.equal(reads.length, 2);
        for (const request of reads)
          assert.deepEqual(request.filters, [
            { field: "country", op: "eq", value: "US" },
          ]);
      }
      reads.length = 0;
      assert.equal(await mount(saved, {}), "BOOKMARK_INVALID");
      await expect(frame.getByRole("alert")).toContainText(
        "Saved view unavailable",
      );
      assert.equal(reads.length, 0);
      await page.close();
      results.push({
        width,
        order: 1,
        restoredTotal: 3000,
        deepLinkReload: true,
        unfilteredQueries: 0,
        downgradeQueries: 0,
      });
    }
    return { results, foreignOrderDenied: true, privateViewDenied: true };
  } finally {
    await pool.end();
    db.close();
  }
}
