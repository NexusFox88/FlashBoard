// Local, synthetic role simulator only. Never grant an application user a role from a URL.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readHostConfig } from "./config.mjs";
const { api, admin, hostOrigin, iframeOrigin, dashboard, port, sessionTtl } =
  readHostConfig(process.env);
if (
  hostOrigin.hostname !== "127.0.0.1" ||
  api.hostname !== "127.0.0.1" ||
  iframeOrigin !== api.origin
)
  throw new Error("Local demo only");
const files = new Map();
for (const [name, type] of [
  ["index.html", "text/html"],
  ["logo.svg", "image/svg+xml"],
  ["embed-events.mjs", "text/javascript"],
  ["controls.mjs", "text/javascript"],
  ["controls.css", "text/css"],
]) {
  files.set(name === "index.html" ? "/" : "/" + name, {
    type,
    body: await readFile(new URL(name, import.meta.url)),
  });
}
// Reconcile against source rows without using the dashboard query compiler.
const db = new DatabaseSync(
  new URL("../service/reporting/orders.db", import.meta.url),
  { readOnly: true },
);
const stmt = db.prepare(
  "SELECT coalesce(sum(amount),0) AS amount FROM orders WHERE tenant_id='alpha' AND (?='' OR market=?) AND day>=? AND day<?",
);
const reference = {};
for (const market of ["", "US", "EU"]) {
  for (const days of [1, 2]) {
    reference[market + "-" + days] = ["03", "02"].map(
      (month) =>
        stmt.get(
          market,
          market,
          "2026-" + month + "-10",
          "2026-" + month + "-" + (10 + days),
        ).amount,
    );
  }
}
const fixed = db
  .prepare(
    "SELECT sum(amount) AS amount FROM orders WHERE tenant_id='alpha' AND market='US'",
  )
  .get().amount;
db.close();
const cookieName = "fb-demo-" + port;
const base = "/api/dashboards/" + encodeURIComponent(dashboard);
async function post(path, token, body, origin) {
  return fetch(new URL(base + path, api), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
      ...(origin ? { Origin: origin } : {}),
    },
    body: JSON.stringify(body),
  });
}
createServer(async (req, res) => {
  const json = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; frame-src " +
      iframeOrigin +
      "; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
  if (req.headers.host !== hostOrigin.host)
    return json(403, { error: "HOST_DENIED" });
  if (req.method === "GET" && files.has(req.url)) {
    const { body, type } = files.get(req.url);
    res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
    return res.end(body);
  }
  if (req.method === "GET" && req.url === "/health")
    return json(200, { status: "ok" });
  if (
    req.method !== "POST" ||
    !["/api/view/finance", "/api/view/visitor"].includes(req.url)
  )
    return json(404, { error: "NOT_FOUND" });
  if (req.headers.origin !== hostOrigin.origin)
    return json(403, { error: "ORIGIN_DENIED" });
  const prior = req.headers.cookie
    ?.split(/; */)
    .find((v) => v.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  const login = /^[0-9a-f-]{36}$/.test(prior ?? "") ? prior : randomUUID();
  res.setHeader(
    "Set-Cookie",
    cookieName + "=" + login + "; Path=/api/view; HttpOnly; SameSite=Strict",
  );
  const finance = req.url === "/api/view/finance";
  try {
    const grant = await post("/embed", admin, {
      allowedOrigins: [iframeOrigin],
      controlOrigin: hostOrigin.origin,
      theme: {
        controls: "collapsed",
        spacing: 16,
        accent: "#084c9a",
        palette: ["#095abd", "#009f99"],
      },
      expiresIn: sessionTtl,
      accessKey: login,
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      permissions: finance
        ? {
            filters: true,
            comparison: true,
            details: true,
            exportCsv: true,
            stateControls: ["market", "window"],
          }
        : {},
    });
    if (!grant.ok) throw new Error();
    const { url, expiresAt, token } = await grant.json();
    if (!token || new URL(url).origin !== iframeOrigin) throw new Error();
    // The same scoped viewer must be denied by the query endpoint, even without the UI.
    if (!finance) {
      const probe = await post(
        "/charts/orders/query",
        token,
        { filters: [] },
        iframeOrigin,
      );
      if (
        probe.status !== 403 ||
        (await probe.json()).error?.code !== "VIEWER_OPERATION_DENIED"
      )
        throw new Error();
    }
    json(200, {
      url,
      expiresAt,
      fixed,
      reference: finance ? reference : { "-1": reference["-1"] },
      detailDenied: !finance,
    });
  } catch {
    json(503, { error: "PREVIEW_UNAVAILABLE" });
  }
}).listen(port, "127.0.0.1", () => console.log("Open " + hostOrigin.origin));
