import { test, expect } from "@playwright/test";
import { exerciseRecovery } from "../g11/recovery.mjs";

for (const backend of ["json", "sqlite"])
  test(
    "G11: the recovered " +
      backend +
      " dashboard renders both tenants before and after rollback",
    async ({ page }, info) => {
      test.skip(
        info.project.name !== "chromium-desktop" ||
          !process.env.SQL_PYTHON ||
          process.env.DATA_EXECUTOR === "upstream" ||
          !!process.env.BROWSER_SQL_DATASET,
        "Run once with the native SQL fixture",
      );
      test.setTimeout(600000);
      await exerciseRecovery(backend, async (origin, login, amount) => {
        await page.context().addCookies([
          {
            domain: new URL(origin).hostname,
            path: "/session",
            name: "session",
            value: login,
            httpOnly: true,
          },
        ]);
        await page.goto(origin + "/app");
        await page.evaluate(async () => {
          const res = await fetch("/session", { method: "POST" });
          if (!res.ok) throw new Error("Host did not authorize the viewer");
          const { url: src } = await res.json();
          const frame = document.createElement("iframe");
          frame.src = src;
          frame.width = "1080";
          frame.height = "700";
          document.querySelector("main").append(frame);
        });
        const tile = page
          .frameLocator("iframe")
          .locator('article[data-chart-id="total"] .fb-metric');
        await expect(tile).toBeVisible();
        await expect
          .poll(async () =>
            Number((await tile.innerText()).replaceAll(",", "")),
          )
          .toBe(amount);
      });
    },
  );
