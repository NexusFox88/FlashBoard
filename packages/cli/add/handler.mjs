import { randomUUID } from "node:crypto";
import { createClient } from "@flash_board/client";
import { createAuthenticatedSessionHandler } from "./authenticated-session.mjs";
import { identity } from "./identity.mjs";
import { mode } from "./mode.mjs";

const sessions = new Map();
const reply = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });
const cookie = "fb_orders_preview";
const path = "/api/flashboard";
const accounts = new Map([
  ["Ada", "acme"],
  ["Ben", "beta"],
]);

// Mount POST /api/flashboard only. Service credentials always stay on the server.
export async function handle(request) {
  const {
    APP_ORIGIN: origin,
    FLASHBOARD_URL: baseUrl,
    FLASHBOARD_DASHBOARD_ID: dashboardId,
    FLASHBOARD_ISSUER: token,
  } = process.env;
  if (request.method !== "POST") return reply({}, 405);
  if (!origin || request.headers.get("origin") !== origin)
    return reply({}, 403);
  const preview =
    process.env.FLASHBOARD_SAMPLE === "orders" &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl);
  const url = new URL(request.url);
  const action = url.searchParams.get("action") ?? "data";
  const country = url.searchParams.get("country");
  if (country !== null && country !== "US") return reply({}, 400);
  if (action === "status") return reply({ preview });
  if (!preview && action !== "data") return reply({}, 403);
  const sid = request.headers
    .get("cookie")
    ?.split(/;\s*/)
    .find((p) => p.startsWith(cookie + "="))
    ?.slice(cookie.length + 1);
  let current = sessions.get(sid);
  if (current && current.until <= Date.now()) {
    sessions.delete(sid);
    current = null;
  }
  try {
    if (preview && action !== "data") {
      if (!accounts.has(action) && action !== "logout") return reply({}, 400);
      if (current) {
        sessions.delete(sid);
        await createClient({ baseUrl, token }).revokeEmbedSessions(
          dashboardId,
          { accessKey: sid },
        );
      }
      const login = accounts.has(action);
      const key = login ? randomUUID() : "";
      if (login) {
        for (const [id, s] of sessions)
          if (s.until <= Date.now()) sessions.delete(id);
        sessions.set(key, {
          tenantId: accounts.get(action),
          accessKey: key,
          until: Date.now() + 900000,
        });
      }
      return reply({ ok: true }, 200, {
        "Set-Cookie":
          cookie +
          "=" +
          key +
          "; HttpOnly; SameSite=Strict; Path=" +
          path +
          "; Max-Age=" +
          (login ? 900 : 0),
      });
    }
    const frame = mode === "dashboard";
    let result;
    const issue = createAuthenticatedSessionHandler({
      hostOrigin: origin,
      authenticate: preview ? async () => current : identity,
      authorize: async (principal) => {
        const { accessKey, tenantId } = principal;
        if (
          typeof tenantId !== "string" ||
          !tenantId.trim() ||
          typeof accessKey !== "string" ||
          !accessKey.trim()
        )
          return null;
        return {
          dashboardId,
          accessKey,
          rowFilters: [{ field: "tenant_id", op: "eq", value: tenantId }],
          permissions: { filters: true },
        };
      },
      issue: async ({ dashboardId: id, ...grant }) => {
        if (!token || !baseUrl) throw Error();
        const api = createClient({ baseUrl, token });
        const session = await api.createEmbed(id, {
          ...grant,
          allowedOrigins: [frame ? new URL(baseUrl).origin : origin],
          expiresIn: 300,
        });
        if (preview && sessions.get(sid) !== current) {
          await api.revokeEmbedSessions(id, { sessionId: session.sessionId });
          throw Error();
        }
        if (frame && new URL(session.url).origin !== new URL(baseUrl).origin)
          throw Error();
        if (!frame) {
          const viewer = createClient({
            baseUrl,
            token: session.token,
            fetch: (url, init) =>
              fetch(url, {
                ...init,
                headers: { ...init.headers, Origin: origin },
              }),
          });
          const data = await viewer.queryChart(
            id,
            mode === "chart" ? "countries" : "total",
            country ? [{ field: "country", op: "eq", value: country }] : [],
          );
          if (data.truncated) throw Error();
          result = {
            rows: data.rows.map(({ revenue, country }) =>
              mode === "chart" ? { country, revenue } : { revenue },
            ),
          };
        }
        return session;
      },
    });
    const response = await issue(request);
    if (preview && current && sessions.get(sid) !== current)
      return reply({}, 401);
    return response.ok && !frame ? reply(result) : response;
  } catch {
    return reply({}, 503);
  }
}
