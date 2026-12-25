import { randomUUID } from "node:crypto";
import { createClient } from "@flash_board/client";
import { NextResponse } from "next/server";

// Loopback fixture only. Replace the two test identities and in-memory login
// with a verified host session and a current membership lookup in production.
const accounts = new Map([
  ["Ada", "acme"],
  ["Ben", "beta"],
]);
const sessions = new Map();
const cookie = "fb_sample_login";
function reply(body, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function POST(request) {
  if (request.headers.get("origin") !== process.env.APP_ORIGIN)
    return reply({}, 403);
  const input = await request.json().catch(() => null);
  if (
    !input ||
    typeof input.action !== "string" ||
    Object.hasOwn(input, "tenant")
  )
    return reply({}, 400);
  const sid = request.cookies.get(cookie)?.value;
  const current = sessions.get(sid);
  const api = createClient({
    baseUrl: process.env.BI_URL,
    token: process.env.ISSUER,
  });
  const dashboardId = process.env.DASHBOARD;
  try {
    if (input.action === "login" || input.action === "logout") {
      if (current) {
        // A grant change under a shared key replaces the older session.
        for (const accessKey of Object.values(current.keys))
          await api.revokeEmbedSessions(dashboardId, { accessKey });
        sessions.delete(sid);
      }
      if (input.action === "logout") {
        const r = reply({});
        r.cookies.delete(cookie);
        return r;
      }
      if (!accounts.has(input.account)) return reply({}, 401);
      const id = randomUUID();
      sessions.set(id, {
        tenant: accounts.get(input.account),
        keys: { iframe: randomUUID(), custom: randomUUID() },
      });
      const r = reply({});
      r.cookies.set(cookie, id, {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
      });
      return r;
    }
    if (!current) return reply({}, 401);
    if (!["iframe", "custom"].includes(input.action)) return reply({}, 400);
    const iframe = input.action === "iframe";
    const analytics = JSON.parse(process.env.GRANT);
    const session = await api.createEmbed(dashboardId, {
      accessKey: current.keys[input.action],
      expiresIn: 300,
      allowedOrigins: [iframe ? process.env.BI_URL : process.env.APP_ORIGIN],
      rowFilters: [{ field: "tenant", op: "eq", value: current.tenant }],
      permissions: iframe ? {} : { analytics, filters: true },
    });
    if (sessions.get(sid) !== current) {
      await api.revokeEmbedSessions(dashboardId, {
        sessionId: session.sessionId,
      });
      return reply({}, 401);
    }
    return reply(
      iframe
        ? { url: session.url }
        : {
            baseUrl: process.env.BI_URL,
            dashboardId,
            token: session.token,
            viewId: analytics.viewId,
          },
    );
  } catch {
    return reply({ error: "Unable to authorize viewer" }, 502);
  }
}
