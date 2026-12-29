import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createViewerClient } from "@flash_board/client/viewer";

const denied = (error) => [401, 403].includes(error.status);
export async function verify(origin, board, passwords, secretValues, db) {
  const { baseUrl, dashboardId } = board;
  const browser = await chromium.launch({ channel: "chromium" });
  const checks = [];
  let checkpoint = "initial page";
  try {
    const open = async (width) => {
      const page = await browser.newPage({
        locale: "en-US",
        viewport: { width, height: 1200 },
      });
      page.setDefaultTimeout(12000);
      page.on("response", (response) => {
        if (
          response.url().startsWith(origin + "/") &&
          response.status() === 200
        ) {
          checks.push(
            response
              .text()
              .then((value) => !secretValues.some((s) => value.includes(s)))
              .catch(() => false),
          );
        }
      });
      await page.goto(origin);
      await page.getByLabel("Password").waitFor();
      return page;
    };
    const api = (page, action, body = {}) =>
      page.evaluate(
        async ([action, body]) => {
          const response = await fetch("/api/" + action, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          await response.text();
          return response.status;
        },
        [action, body],
      );
    const dashboard = (page) => page.frameLocator("iframe");
    const total = async (page, value) => {
      await dashboard(page)
        .locator(".fb-metric")
        .filter({ hasText: value })
        .waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    const login = async (page, person) => {
      await page.getByLabel("Account").selectOption(person);
      await page.getByLabel("Password").fill(passwords[person]);
      await page.getByRole("button", { name: "Sign in" }).click();
      await total(page, "$4,000");
    };
    async function viewer(page, source = baseUrl) {
      const url = new URL(await page.locator("iframe").getAttribute("src"));
      assert.equal(url.origin, baseUrl);
      const key = new URLSearchParams(url.hash.slice(1)).get("token");
      assert(key);
      const client = createViewerClient({
        baseUrl,
        token: key,
        fetch: (url, options) =>
          fetch(url, {
            ...options,
            headers: { ...options.headers, Origin: source },
          }),
      });
      return async (filters) =>
        (await client.queryChart(dashboardId, "revenue", filters)).rows[0]
          .revenue;
    }
    const owner = await open(1440);
    checkpoint = "authentication";
    assert.equal(await api(owner, "viewer", { tenant: "north" }), 401);
    assert.equal(
      await api(owner, "login", { person: "alex", password: passwords.sam }),
      403,
    );
    await login(owner, "alex");
    assert.equal(
      await api(owner, "login", { person: "sam", password: passwords.sam }),
      403,
    );
    const [cookie] = await owner.context().cookies();
    assert(cookie.httpOnly && cookie.sameSite === "Strict");
    assert.equal(
      (await owner.context().cookies([baseUrl + "/api/health"])).length,
      0,
    );
    const north = await viewer(owner);
    assert.equal(Number(await north()), 4000);
    checkpoint = "scoped query and signed origins";
    await assert.rejects(await viewer(owner, origin), denied);
    await assert.rejects(
      () => north([{ field: "tenant", op: "eq", value: "paper" }]),
      (e) => [400, 403].includes(e.status),
    );
    const frame = dashboard(owner);
    await frame.getByText("Dashboard controls", { exact: true }).click();
    await frame.getByLabel("Market", { exact: true }).fill("US");
    await total(owner, "$2,600");
    console.log(
      "Owner · Studio North 4000 · US 2600 · foreign origin and tenant filter denied",
    );
    checkpoint = "workspace change";
    await owner.locator("#tenant").selectOption("paper");
    await total(owner, "$9,000");
    await assert.rejects(north, denied);
    assert.equal(await api(owner, "viewer", { tenant: "north" }), 403);
    const paper = await viewer(owner);
    await owner.locator("#tenant").selectOption("north");
    await total(owner, "$4,000");
    await assert.rejects(paper, denied);
    console.log(
      "Paper Supply 9000 · previous viewer grants revoked on both switches",
    );

    checkpoint = "member roles";
    const member = await open(390);
    await login(member, "sam");
    assert(await member.locator("#tenant").isDisabled());
    assert.equal(await api(member, "member", { enabled: false }), 403);
    assert.equal(await api(member, "select", { tenant: "paper" }), 403);
    assert.equal(
      await api(member, "viewer", { tenant: "north", role: "owner" }),
      403,
    );
    const old = await viewer(member);
    assert.equal(Number(await old()), 4000);
    checkpoint = "membership revocation";
    await owner.getByRole("button", { name: "Revoke access" }).click();
    await owner.getByRole("button", { name: "Restore access" }).waitFor();
    await assert.rejects(old, denied);
    await member.getByRole("heading", { name: "Access revoked" }).waitFor();
    assert.equal(await member.locator("iframe").count(), 0);
    assert.equal(await api(member, "viewer", { tenant: "north" }), 403);
    // Shorten an inactive session before any replacement viewer grant exists.
    await db.query(
      "UPDATE logins SET expires_at=clock_timestamp()+interval '16 seconds' WHERE person='sam'",
    );
    await owner.getByRole("button", { name: "Restore access" }).click();
    await total(member, "$4,000");
    await assert.rejects(old, denied);
    console.log(
      "Viewer · role escalation blocked · old iframe denied before and after restoration",
    );

    checkpoint = "session expiry";
    const restored = await viewer(member);
    assert.equal(Number(await restored()), 4000);
    await member
      .getByRole("button", { name: "Sign in" })
      .waitFor({ timeout: 25000 });
    assert.equal(await member.locator("iframe").count(), 0);
    await assert.rejects(restored, denied);
    assert.equal(await api(member, "viewer", { tenant: "north" }), 401);
    checkpoint = "logout";
    const final = await viewer(owner);
    await owner.route(
      "**/api/logout",
      (route) => route.fulfill({ status: 503, body: "" }),
      { times: 1 },
    );
    await owner.getByRole("button", { name: "Sign out" }).click();
    await owner.getByText("Sign out failed. Try again.").waitFor();
    assert.equal(await owner.locator("iframe").count(), 0);
    await owner.getByRole("button", { name: "Sign out" }).click();
    await owner.getByRole("button", { name: "Sign in" }).waitFor();
    await assert.rejects(final, denied);
    assert.equal(await api(owner, "viewer", { tenant: "north" }), 401);
    assert(checks.length > 12 && (await Promise.all(checks)).every(Boolean));
    console.log(
      "Session expiry and sign out passed · server secrets absent from portal responses",
    );
  } catch (error) {
    console.error("Check failed at " + checkpoint);
    throw error;
  } finally {
    await browser.close();
  }
}
