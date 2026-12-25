import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
export async function verify(origin, config, sql) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    page.setDefaultTimeout(10000);
    const target = origin + "/api/revenue";
    const request = (data, headers = {}) =>
      page.request.post(target, { headers: { origin, ...headers }, data });
    const read = { action: "read" };
    assert.equal((await request(read)).status(), 401);
    assert.equal(
      (await request(read, { origin: "https://invalid.example" })).status(),
      403,
    );
    assert.equal(
      (
        await request({ action: "login", account: "ada", password: "wrong" })
      ).status(),
      401,
    );
    let calls = 0;
    page.on("request", (r) => {
      if (r.url() === target && r.postDataJSON().action === "read") calls++;
    });
    await page.goto(origin);
    const button = (name) => page.getByRole("button", { name, exact: true });
    for (const [account, tenant, width, total, us] of [
      ["ada", "acme", 1440, 4000, 2600],
      ["ben", "beta", 390, 9000, 5200],
      ["cam", null, 390, 0, 0],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.move(1, 1);
      await page.getByLabel("Account").selectOption(account);
      await page.getByLabel("Password").fill("sample-only");
      const waiting = page.waitForResponse(
        (r) =>
          r.url() === target && r.request().postDataJSON().action === "read",
      );
      await button("Sign in").click();
      const res = await waiting;
      const report = { account, width, total, us, status: res.status() };
      assert.equal(res.status(), tenant ? 200 : 403);
      const data = tenant ? await res.json() : null;
      assert.match(res.headers()["cache-control"], /no-store/);
      if (tenant) {
        assert.equal(data.tenant, tenant);
        const fixture = JSON.parse(await readFile("sample.json", "utf8"))[
          tenant
        ];
        const sorted = (rows) =>
          rows
            .slice()
            .sort(
              (a, b) => a.month - b.month || a.country.localeCompare(b.country),
            );
        assert.deepEqual(sorted(data.rows), sorted(fixture.rows));
        assert.deepEqual(Object.keys(data).sort(), ["rows", "tenant"]);
        assert(!JSON.stringify(data).includes(config.ISSUER));
        const source = await sql(
          "SELECT month,country,SUM(amount) FROM orders WHERE tenant='" +
            tenant +
            "' GROUP BY month,country ORDER BY month,country",
        );
        assert.equal(
          data.rows
            .map((r) => [r.month, r.country, r.revenue].join("|"))
            .sort()
            .join("\n"),
          source,
        );
        const output = async (n) =>
          assert.equal(
            await page.locator("output").innerText(),
            "$" + n.toLocaleString("en-US"),
          );
        await page
          .locator("[data-slot=chart] .recharts-rectangle")
          .first()
          .waitFor();
        await output(total);
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        if (process.env.CAPTURE)
          await page.getByTestId("report").screenshot({
            path: process.env.CAPTURE + "/sales-" + width + ".png",
          });
        const before = calls;
        await button("US").click();
        await output(us);
        await button("Table").click();
        await page.locator("tbody").waitFor();
        assert.equal(await page.locator("tbody tr").count(), 6);
        await button("All").click();
        await output(total);
        await button("Chart").click();
        await page.locator(".recharts-rectangle").first().waitFor();
        report.extraReads = calls - before;
        assert.equal(report.extraReads, 0);
        report.override = (
          await request({ ...read, tenant: "other" })
        ).status();
        assert.equal(report.override, 400);
        if (account === "ada") {
          await sql("DELETE FROM memberships WHERE tenant='acme'");
          const denied = page.waitForResponse(target);
          await button("Refresh").click();
          report.removed = (await denied).status();
          assert.equal(report.removed, 403);
          await page.getByText("No team access").waitFor();
          assert.equal(await page.locator("output").count(), 0);
        }
      } else {
        await page.getByText("No team access").waitFor();
        assert.equal(await page.locator("output").count(), 0);
        assert.deepEqual(await (await request(read)).json(), {});
      }
      const oldCookie = (await page.context().cookies()).find(
        (x) => x.name === "portal",
      );
      await button("Sign out").click();
      await button("Sign in").waitFor();
      report.replay = (
        await request(read, { cookie: "portal=" + oldCookie.value })
      ).status();
      assert.equal(report.replay, 401);
      console.log(JSON.stringify(report));
    }
  } finally {
    await browser.close();
  }
}
