import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@flash_board/client";
import { supabase } from "../../../supabase.mjs";

const logins = new Map();
const cookie = "portal";
function reply(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function POST(request) {
  const { APP_ORIGIN, ISSUER, BI_URL, DASHBOARD } = process.env;
  if (
    !process.env.LOCAL_AUTH ||
    !APP_ORIGIN ||
    request.headers.get("origin") !== APP_ORIGIN
  )
    return reply({}, 403);
  const input = await request.json().catch(() => null);
  if (!input || new URL(request.url).search) return reply({}, 400);
  const { action, account, password } = input;
  const fields =
    action === "login" ? ["action", "account", "password"] : ["action"];
  if (Object.keys(input).some((k) => !fields.includes(k)))
    return reply({}, 400);
  const id = request.cookies.get(cookie)?.value;
  try {
    if (action === "logout") {
      logins.delete(id);
      const res = reply({});
      res.cookies.delete(cookie);
      return res;
    }
    if (action === "login") {
      if (
        !["ada", "ben", "cam"].includes(account) ||
        typeof password !== "string"
      )
        return reply({}, 400);
      logins.delete(id);
      const { data, error } = await supabase().auth.signInWithPassword({
        email: account + "@example.invalid",
        password,
      });
      if (error || !data.session) return reply({}, 401);
      const key = randomUUID();
      logins.set(key, data.session.access_token);
      const res = reply({});
      res.cookies.set(cookie, key, {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: 3600,
      });
      return res;
    }
    if (action !== "read") return reply({}, 400);
    const token = logins.get(id);
    if (!token) return reply({}, 401);
    const db = supabase(token);
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token);
    if (error || !user) {
      logins.delete(id);
      return reply({}, 401);
    }
    const membership = async () => {
      const { data, error } = await db
        .from("memberships")
        .select("tenant")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw Error("Membership unavailable");
      return data?.tenant;
    };
    const tenant = await membership();
    if (!tenant) return reply({}, 403);
    const api = createClient({
      baseUrl: BI_URL,
      token: ISSUER,
      timeoutMs: 8000,
    });
    const grant = await api.createEmbed(DASHBOARD, {
      allowedOrigins: [APP_ORIGIN],
      expiresIn: 60,
      permissions: {},
      rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
    });
    try {
      const viewer = createClient({
        baseUrl: BI_URL,
        token: grant.token,
        timeoutMs: 8000,
        fetch: (url, init) => {
          const headers = new Headers(init.headers);
          headers.set("origin", APP_ORIGIN);
          return fetch(url, { ...init, headers, cache: "no-store" });
        },
      });
      const { rows } = await viewer.queryChart(DASHBOARD, "monthly", []);
      if ((await membership()) !== tenant || logins.get(id) !== token)
        return reply({}, 403);
      return reply({
        tenant,
        rows: rows.map((r) => ({
          month: Number(r.month),
          country: r.country,
          revenue: Number(r.revenue),
        })),
      });
    } finally {
      await api.revokeEmbedSessions(DASHBOARD, { sessionId: grant.sessionId });
    }
  } catch {
    return reply({}, 502);
  }
}
