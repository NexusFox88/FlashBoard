import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { build } from "esbuild";
import { createClient } from "@flash_board/client";

// Local exercise only. In an application, replace these public fixtures with your
// verified login and membership lookup. Never trust a tenant sent by the browser.
const accounts = new Map([
  ["alex", { password: "sample-a", tenant: "acme" }],
  ["bea", { password: "sample-b", tenant: "beta" }],
]);
const {
  HOST_ORIGIN: origin,
  FLASHBOARD_URL: baseUrl,
  FLASHBOARD_ADMIN_TOKEN: token,
  FLASHBOARD_DASHBOARD_ID: dashboardId,
} = parseEnv(await readFile(".demo/host/.env", "utf8"));
const admin = createClient({ baseUrl, token });
const { host, port } = new URL(origin);
const cookie = "orders_" + port;
const logins = new Map();
const assets = new Map([["/", ["text/html", await readFile("index.html")]]]);
const bundle = await build({
  entryPoints: ["app.jsx"],
  bundle: true,
  jsx: "automatic",
  write: false,
  outdir: "dist",
  define: { "process.env.NODE_ENV": '"production"' },
});
for (const asset of bundle.outputFiles) {
  const css = asset.path.endsWith(".css");
  assets.set(css ? "/app.css" : "/app.js", [
    css ? "text/css" : "text/javascript",
    asset.contents,
  ]);
}
export const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; frame-src " +
      baseUrl +
      "; connect-src 'self' " +
      baseUrl +
      "; style-src 'self' 'unsafe-inline'",
  );
  function send(status, value) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  }
  try {
    if (req.headers.host !== host) return send(403);
    const file = assets.get(req.url);
    if (req.method === "GET" && file) {
      res.writeHead(200, { "Content-Type": file[0] + "; charset=utf-8" });
      return res.end(file[1]);
    }
    if (req.method !== "POST" || req.headers.origin !== origin)
      return send(403);
    const sid = req.headers.cookie
      ?.split("; ")
      .find((s) => s.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    const login = logins.get(sid);
    const setLogin = (id, seconds) =>
      res.setHeader(
        "Set-Cookie",
        cookie +
          "=" +
          id +
          "; HttpOnly; SameSite=Strict; Path=/session; Max-Age=" +
          seconds,
      );
    if (req.url === "/session/login") {
      if (login) return send(409);
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return send(413);
      }
      const form = new URLSearchParams(body);
      const user = accounts.get(form.get("user"));
      if (!user || user.password !== form.get("password")) return send(401);
      const id = randomUUID();
      const record = {
        tenant: user.tenant,
        accessKey: randomUUID(),
        summary: false,
      };
      logins.set(id, record);
      setTimeout(() => logins.delete(id), 900000).unref();
      setLogin(id, 900);
      return send(200, {});
    }
    if (!login) return send(401);
    const revoke = () =>
      admin.revokeEmbedSessions(dashboardId, { accessKey: login.accessKey });
    if (req.url === "/session/logout") {
      logins.delete(sid);
      setLogin("", 0);
      await revoke();
      return send(200, {});
    }
    if (req.url === "/session/restrict") {
      login.summary = true;
      await revoke();
      return send(200, {});
    }
    if (!["/session/chart", "/session/iframe"].includes(req.url))
      return send(404);
    const iframe = req.url === "/session/iframe";
    const { tenant, accessKey, summary } = login;
    const session = await admin.createEmbed(dashboardId, {
      accessKey,
      expiresIn: 300,
      allowedOrigins: [iframe ? baseUrl : origin],
      rowFilters: [{ field: "tenant_id", op: "eq", value: tenant }],
      permissions: summary
        ? {}
        : { filters: true, details: true, exportCsv: true },
    });
    if (logins.get(sid) !== login || summary !== login.summary) {
      await admin.revokeEmbedSessions(dashboardId, {
        sessionId: session.sessionId,
      });
      return send(401);
    }
    send(200, {
      tenant,
      summary,
      ...(iframe
        ? { url: session.url }
        : { baseUrl, dashboardId, token: session.token }),
    });
  } catch {
    send(503);
  }
});
server.listen(Number(port), "127.0.0.1", () => console.log("Open " + origin));
