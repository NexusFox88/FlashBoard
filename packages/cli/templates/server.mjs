import http from "node:http";
import { readFile } from "node:fs/promises";
const required = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}`);
  return v;
};
const api = new URL(required("FLASHBOARD_URL"));
const iframeOrigin = new URL(required("FLASHBOARD_IFRAME_ORIGIN")).origin;
const admin = required("FLASHBOARD_ADMIN_TOKEN");
const sessionTtl = Number(process.env.SESSION_TTL_SECONDS || 900);
if (!Number.isInteger(sessionTtl) || sessionTtl < 10 || sessionTtl > 3600)
  throw new Error("SESSION_TTL_SECONDS must be an integer from 10 to 3600");
const dashboard = required("FLASHBOARD_DASHBOARD_ID");
const hostOrigin = new URL(required("HOST_ORIGIN"));
if (
  !["http:", "https:"].includes(api.protocol) ||
  !["http:", "https:"].includes(hostOrigin.protocol)
)
  throw new Error("HTTP(S) URLs required");
// Local-only starter. In your real app, replace this fixed policy with authenticated user permissions.
const rowFilters = JSON.parse(required("FLASHBOARD_ROW_FILTERS"));
if (!Array.isArray(rowFilters))
  throw new Error(
    "FLASHBOARD_ROW_FILTERS must be a JSON array (explicit [] allows all rows)",
  );
const port = Number(process.env.PORT || hostOrigin.port || 4175);
const sessionScript = await readFile(new URL("./session.mjs", import.meta.url));
const html = await readFile(new URL("./index.html", import.meta.url));
function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.headers.host !== hostOrigin.host)
    return json(res, 403, {
      error: { code: "HOST_DENIED", message: "Unexpected host" },
    });
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src ${iframeOrigin}; base-uri 'none'; frame-ancestors 'none'`,
    });
    return res.end(html);
  }
  if (req.method === "GET" && req.url === "/session.mjs") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    return res.end(sessionScript);
  }
  if (req.method === "GET" && req.url === "/health")
    return json(res, 200, { status: "ok" });
  if (req.method === "POST" && req.url === "/api/session") {
    if (req.headers.origin !== hostOrigin.origin)
      return json(res, 403, {
        error: { code: "ORIGIN_DENIED", message: "Unexpected origin" },
      });
    try {
      const response = await fetch(
        new URL(`/api/dashboards/${encodeURIComponent(dashboard)}/embed`, api),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${admin}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            expiresIn: sessionTtl,
            allowedOrigins: [iframeOrigin],
            rowFilters,
          }),
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        },
      );
      if (!response.ok)
        return json(res, 502, {
          error: {
            code: "SESSION_FAILED",
            message: "Check dashboard ID, policy and API credentials",
            upstreamStatus: response.status,
          },
        });
      const session = await response.json();
      if (new URL(session.url).origin !== iframeOrigin)
        return json(res, 502, {
          error: {
            code: "ORIGIN_MISMATCH",
            message: "PUBLIC_APP_URL must match FLASHBOARD_IFRAME_ORIGIN",
          },
        });
      return json(res, 200, { url: session.url, expiresAt: session.expiresAt });
    } catch {
      return json(res, 502, {
        error: {
          code: "SESSION_UNAVAILABLE",
          message: "Unable to issue session",
        },
      });
    }
  }
  return json(res, 404, {
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Embed starter listening at ${hostOrigin.origin}`),
);
