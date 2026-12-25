import { createHash } from "node:crypto";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { createLogin } from "./auth.mjs";
import { createAuthenticatedSessionHandler } from "./authenticated-session.mjs";
import { readHostConfig } from "./config.mjs";
const { api, iframeOrigin, admin, sessionTtl, hostOrigin, port, dashboard } =
  readHostConfig(process.env);
const accessKey = (principal) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        hostOrigin.origin,
        principal.issuer,
        principal.loginSessionId,
      ]),
    )
    .digest("hex");
async function revokeLogin(principal) {
  const response = await fetch(
    new URL(
      `/api/dashboards/${encodeURIComponent(dashboard)}/embed/sessions/revoke`,
      api,
    ),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${admin}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ accessKey: accessKey(principal) }),
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    },
  );
  if (!response.ok) throw new Error("Session revocation unavailable");
}
const login = await createLogin({
  onSessionEnd: revokeLogin,
  issuer: process.env.OIDC_ISSUER,
  clientId: process.env.OIDC_CLIENT_ID,
  clientSecret: process.env.OIDC_CLIENT_SECRET,
  hostOrigin: hostOrigin.origin,
}).catch(() => {
  console.error(
    "OIDC initialization failed. Check issuer, client configuration and network access.",
  );
  process.exit(1);
});
const session = (request) => {
  let issuingPrincipal;
  return createAuthenticatedSessionHandler({
    hostOrigin: hostOrigin.origin,
    authenticate: (request) => (issuingPrincipal = login.authenticate(request)),
    authorize: async (principal) => {
      // Reload on every issuance, including renewal: removal takes effect without restarting.
      const grants = JSON.parse(
        await readFile(new URL("./permissions.json", import.meta.url), "utf8"),
      );
      const grant = grants.find(
        (g) => g.issuer === principal.issuer && g.subject === principal.subject,
      );
      if (!grant || typeof grant.tenantId !== "string" || !grant.tenantId) {
        await login.endSession(principal);
        return null;
      }
      return {
        dashboardId: dashboard,
        accessKey: accessKey(principal),
        quotaKey: createHash("sha256")
          .update(
            JSON.stringify([
              hostOrigin.origin,
              principal.issuer,
              grant.tenantId,
            ]),
          )
          .digest("hex"),
        permissions: grant.permissions,
        rowFilters: grant.rowFilters ?? [
          { field: "tenant_id", op: "eq", value: grant.tenantId },
        ],
        ...(grant.identity === undefined ? {} : { identity: grant.identity }),
      };
    },
    issue: async (grant) => {
      const expiresIn = Math.min(
        sessionTtl,
        Math.floor((issuingPrincipal.loginExpiresAt - Date.now()) / 1000),
      );
      if (expiresIn < 1 || !login.isActive(issuingPrincipal))
        throw new Error("Login expired");
      const response = await fetch(
        new URL(
          `/api/dashboards/${encodeURIComponent(grant.dashboardId)}/embed`,
          api,
        ),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${admin}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            expiresIn,
            allowedOrigins: [iframeOrigin],
            controlOrigin: hostOrigin.origin,
            rowFilters: grant.rowFilters,
            permissions: grant.permissions,
            quotaKey: grant.quotaKey,
            accessKey: grant.accessKey,
            ...(grant.identity === undefined
              ? {}
              : { identity: grant.identity }),
          }),
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        },
      );
      if (!response.ok) throw new Error("Session unavailable");
      const result = await response.json();
      if (!login.isActive(issuingPrincipal)) {
        await revokeLogin(issuingPrincipal);
        throw new Error("Login ended during session issuance");
      }
      if (new URL(result.url).origin !== iframeOrigin)
        throw new Error("Origin mismatch");
      return result;
    },
  })(request);
};
const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.headers.host !== hostOrigin.host) {
    res.writeHead(403).end();
    return;
  }
  try {
    // Only selected headers are passed; browser bodies never reach policy selection.
    const request = new Request(new URL(req.url, hostOrigin), {
      method: req.method,
      headers: {
        cookie: req.headers.cookie || "",
        origin: req.headers.origin || "",
      },
    });
    const path = new URL(request.url).pathname;
    let response;
    if (["/login", "/callback", "/logout"].includes(path))
      response = await login.handle(request);
    else if (path === "/api/session") response = await session(request);
    else if (req.method === "GET" && path === "/") {
      const signedIn = login.authenticate(request);
      response = new Response(
        signedIn
          ? html.replace(
              "<body>",
              '<body><button id="sign-out" type="button">Sign out</button><script>document.querySelector("#sign-out").addEventListener("click", async () => { const response = await fetch("/logout", {method:"POST"}); if (response.ok) location.replace("/"); else document.querySelector("#sign-out").textContent = "Retry sign out"; });</script>',
            )
          : '<!doctype html><html lang="en"><title>Sign in · FlashBoard</title><body><h1>Your analytics</h1><p>Sign in with your existing account to see your workspace data.</p><a href="/login">Sign in</a></body></html>',
        {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src ${iframeOrigin}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
          },
        },
      );
    } else if (
      req.method === "GET" &&
      ["/session.mjs", "/embed-events.mjs"].includes(path)
    )
      response = new Response(
        await readFile(new URL("." + path, import.meta.url)),
        { headers: { "Content-Type": "text/javascript" } },
      );
    else response = new Response(null, { status: 404 });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res
      .writeHead(503, { "Content-Type": "application/json" })
      .end(JSON.stringify({ error: { code: "UNAVAILABLE" } }));
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Authenticated embed host: ${hostOrigin.origin}`),
);
