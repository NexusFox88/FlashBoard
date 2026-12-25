import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createAuthenticatedSessionHandler } from "../../packages/cli/templates/authenticated-session.mjs";

export async function openHost(f) {
  const browser = await chromium.launch();
  const host = createServer().listen(0, "127.0.0.1");
  await once(host, "listening");
  const origin = "http://127.0.0.1:" + host.address().port;
  const users = new Map(),
    revoked = new Set();
  const handler = createAuthenticatedSessionHandler({
    hostOrigin: origin,
    authenticate: (req) => users.get(req.headers.get("cookie")),
    authorize: (tenant) =>
      revoked.has(tenant)
        ? null
        : {
            dashboardId: f.board.id,
            ...f.scope(tenant, f.policy.finance),
            accessKey: "host-" + tenant,
          },
    issue: ({ dashboardId, ...policy }) =>
      f.verifier.api.createEmbed(dashboardId, {
        ...policy,
        expiresIn: 240,
        allowedOrigins: [f.baseUrl],
      }),
  });
  host.on("request", async (req, res) => {
    if (req.url === "/app") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end("<main></main>");
    }
    if (req.url !== "/session" || req.method !== "POST") {
      res.writeHead(404);
      return res.end();
    }
    const reply = await handler(
      new Request(origin + "/session", {
        method: "POST",
        headers: {
          Origin: req.headers.origin ?? "",
          Cookie: req.headers.cookie ?? "",
        },
      }),
    );
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    res.end(await reply.text());
  });
  async function view(tenant, expected) {
    const page = await browser.newPage();
    const login = randomUUID();
    users.set("session=" + login, tenant);
    try {
      await page.context().addCookies([
        {
          name: "session",
          value: login,
          httpOnly: true,
          domain: "127.0.0.1",
          path: "/session",
        },
      ]);
      await page.goto(origin + "/app");
      const token = await page.evaluate(async () => {
        const reply = await fetch("/session", { method: "POST" });
        if (!reply.ok) throw Error("Session denied");
        const { url } = await reply.json();
        const frame = document.createElement("iframe");
        frame.src = url;
        frame.width = 1040;
        frame.height = 720;
        document.querySelector("main").append(frame);
        return new URLSearchParams(new URL(url).hash.slice(1)).get("token");
      });
      assert.ok(token);
      const tile = page
        .frameLocator("iframe")
        .locator('article[data-chart-id="total"] .fb-metric');
      await expect(tile).toBeVisible({ timeout: 15000 });
      await expect
        .poll(async () => Number((await tile.innerText()).replaceAll(",", "")))
        .toBe(expected);
      const read = () => f.viewer(token).queryChart(f.board.id, "total");
      assert.equal((await read()).rows[0].revenue, expected);
      return read;
    } finally {
      await page.close();
    }
  }
  async function pair(expected) {
    return [await view("alpha", expected[0]), await view("beta", expected[1])];
  }
  async function revoke(read) {
    revoked.add("beta");
    const cookie = [...users].find(([, tenant]) => tenant === "beta")[0];
    const res = await fetch(origin + "/session", {
      method: "POST",
      headers: { Cookie: cookie, Origin: origin },
    });
    assert.equal(res.status, 403);
    await f.verifier.api.revokeEmbedSessions(f.board.id, {
      accessKey: "host-beta",
    });
    await assert.rejects(read(), { status: 403 });
    revoked.delete("beta");
  }
  return {
    pair,
    revoke,
    close: async () => {
      await browser.close();
      host.close();
    },
  };
}
