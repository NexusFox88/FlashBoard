import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import Database from "better-sqlite3";
import { chmod, mkdtemp, rm, rename } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { createClient } from "@flash_board/client";
import { createServer } from "../../apps/server/dist/index.js";
import { fixture } from "../../examples/metric-review/fixture.mjs";
import { verify } from "../../examples/metric-review/verify.mjs";

async function comparison() {
  const dir = await mkdtemp(join(tmpdir(), "periods-"));
  const path = join(dir, "source.db");
  const db = new Database(path);
  db.exec(
    "CREATE TABLE periods(tenant TEXT,market TEXT,occurred_at TEXT,usd INTEGER); INSERT INTO periods VALUES('private','US','2026-03-09T00:00:00Z',100),('private','US','2026-03-10T00:00:00Z',120),('other','US','2026-03-10T00:00:00Z',87654)",
  );
  db.close();
  await chmod(path, 0o444);
  const token = randomBytes(32).toString("hex");
  const api = await createServer({
    port: 0,
    dataDir: join(dir, "metadata"),
    adminToken: token,
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    staticDir: resolve("apps/playground/dist"),
  });
  const dispose = async () => {
    api.close();
    await once(api, "close");
    await rm(dir, { recursive: true, force: true });
  };
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  try {
    const baseUrl = "http://127.0.0.1:" + api.address().port;
    const admin = createClient({ baseUrl, token });
    const connection = await admin.createConnection({
      name: "Comparison",
      connectionString: "sqlite://" + path,
    });
    const source = await admin.createDataset({
      name: "Sales",
      connectionId: connection.id,
      schema: "main",
      table: "periods",
      columns: ["tenant", "market", "occurred_at", "usd"],
    });
    const model = await admin.createSemanticView({
      name: "Sales",
      datasetId: source.id,
      grain: { kind: "rows", keys: ["tenant", "market", "occurred_at"] },
      dimensions: [
        { field: "occurred_at", label: "When", type: "timestamp" },
        { field: "market", label: "Market", type: "string", filterable: true },
      ],
      time: { field: "occurred_at", timezone: "UTC", grains: ["day"] },
      metrics: [
        {
          id: "revenue",
          label: "Revenue",
          description: "Gross daily revenue.",
          kind: "aggregate",
          op: "sum",
          field: "usd",
          format: { style: "currency", currency: "USD", precision: 2 },
        },
      ],
    });
    const chart = {
      id: "total",
      title: "Sales",
      type: "metric",
      y: "revenue",
      showExplanation: true,
      query: {
        datasetId: source.id,
        semantic: { viewId: model.id, metrics: ["revenue"] },
        comparison: {
          range: {
            field: "occurred_at",
            type: "timestamp",
            range: { kind: "absolute", start: "2026-03-10", end: "2026-03-11" },
          },
          baseline: "previous_period",
        },
      },
    };
    const board = await admin.createDashboard({
      title: "Daily",
      filters: [{ field: "market", type: "text", label: "Market" }],
      charts: [chart, { ...chart, id: "hidden", showExplanation: false }],
    });
    return { baseUrl, admin, board, dispose, path };
  } catch (e) {
    await dispose();
    throw e;
  }
}

for (const surface of ["React", "iframe"])
  test(
    surface + " · inspect current, previous and two isolated net amounts",
    async ({ page }) => {
      test.skip(
        process.env.DATA_EXECUTOR === "upstream",
        "Uses the native SQLite fixture",
      );
      test.slow();
      const js = (
        await build({
          stdin: {
            resolveDir: process.cwd(),
            loader: "jsx",
            contents: `import React from "react";import {createRoot} from "react-dom/client";import {EmbeddedDashboard} from "@flash_board/react";window.mount=props=>createRoot(document.querySelector("main")).render(<EmbeddedDashboard {...props}/>);`,
          },
          bundle: true,
          write: false,
          define: { "process.env.NODE_ENV": '"production"' },
        })
      ).outputFiles[0].text;
      async function show({ baseUrl, board, admin }, tenant) {
        const session = await admin.createEmbed(board.id, {
          allowedOrigins: [baseUrl],
          rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
        });
        await page.route(baseUrl + "/host", (route) =>
          route.fulfill({ contentType: "text/html", body: "<main></main>" }),
        );
        await page.goto(baseUrl + "/host");
        if (surface === "React") {
          await page.addScriptTag({ content: js });
          await page.evaluate((props) => window.mount(props), {
            baseUrl,
            token: session.token,
            dashboardId: board.id,
          });
          return page;
        }
        await page.evaluate(
          (url) => {
            const frame = document.createElement("iframe");
            frame.src = url;
            frame.width = 950;
            frame.height = 780;
            document.body.append(frame);
          },
          session.url.replace(new URL(session.url).origin, baseUrl),
        );
        return page.frameLocator("iframe");
      }
      const a = await comparison();
      try {
        const app = await show(a, "private");
        await app.getByLabel("Market", { exact: true }).fill("US");
        const card = app.locator('[data-chart-id="total"]');
        await card.getByRole("button", { name: "Explain this result" }).click();
        const panel = card.locator(".fb-explanation");
        await expect(panel).toContainText('market eq "US"');
        await expect(
          app.locator('[data-chart-id="hidden"] .fb-explanation-control'),
        ).toHaveCount(0);
        const point = panel.locator(".fb-point");
        for (const [name, value, day] of [
          ["Current", "120.00", 10],
          ["Previous", "100.00", 9],
        ]) {
          await point
            .getByRole("button", { name: new RegExp("^" + name) })
            .click();
          await expect(point.locator("strong")).toContainText(value + " USD");
          await expect(point).toContainText("definition v1");
          await expect(point).toContainText("Gross daily revenue.");
          await expect(point).toContainText(
            "2026-03-" + String(day).padStart(2, "0") + " to",
          );
          await expect(panel).not.toContainText(/private"|87654|SELECT /);
        }
        await point
          .getByRole("button", { name: "Verify by rerunning query" })
          .click();
        await expect(point).toContainText("Exact replay verified");
        const verifyAgain = () =>
          point
            .getByRole("button", { name: "Verify by rerunning query" })
            .click();
        await chmod(a.path, 0o600);
        const db = new Database(a.path);
        db.exec("UPDATE periods SET usd=121 WHERE usd=120");
        db.close();
        await chmod(a.path, 0o444);
        await verifyAgain();
        await expect(point.getByRole("status")).toHaveText(
          "Source data changed.",
        );
        await rename(a.path, a.path + ".old");
        await verifyAgain();
        await expect(point.getByRole("status")).toHaveText(
          "The original snapshot is unavailable.",
        );
        await rename(a.path + ".old", a.path);
        await a.admin.revokeEmbeds(a.board.id);
        await verifyAgain();
        await expect(point.getByRole("status")).toContainText(
          "Check access and refresh the chart.",
        );
        await expect(point.locator("strong")).toContainText("100.00 USD");
      } finally {
        await a.dispose();
      }
      const f = await fixture({ explain: true });
      try {
        const d = await f.create("net");
        expect((await verify(f, d)).passed).toBe(true);
        await f.publisher.api.publishDraft(d.id, {
          expectedVersion: d.version,
        });
        for (const [tenant, value, other] of [
          ["alpha", "1,130.00", "460.00"],
          ["beta", "460.00", "1,130.00"],
        ]) {
          const app = await show(f, tenant);
          const card = app.locator('[data-chart-id="total"]');
          await card
            .getByRole("button", { name: "Explain this result" })
            .click();
          const panel = card.locator(".fb-explanation");
          const point = panel.locator(".fb-point");
          await point.getByRole("button", { name: /^Revenue/ }).click();
          await expect(point.locator("strong")).toContainText(value + " USD");
          await expect(point).toContainText("definition v2");
          await expect(point).toContainText("2026-01-01 to 2026-02-01");
          await expect(point).toContainText("Gross less settled refunds.");
          await expect(panel).toContainText("No viewer dimension filters.");
          await expect(panel).not.toContainText(/alpha|beta|SELECT /);
          await expect(panel).not.toContainText(other);
          await expect(
            app.getByText("January 2026 · USD", { exact: true }),
          ).toBeVisible();
        }
      } finally {
        await f.dispose();
      }
    },
  );
