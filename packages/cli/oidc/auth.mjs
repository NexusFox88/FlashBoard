import * as oidc from "openid-client";
import { randomBytes } from "node:crypto";

// Single-process example: opaque cookies, bounded server-side sessions, no tokens in browser storage.
export async function createLogin({
  issuer,
  clientId,
  clientSecret,
  hostOrigin,
  transport,
  onSessionEnd = async () => {},
}) {
  const origin = new URL(hostOrigin);
  if (
    origin.origin !== hostOrigin ||
    !(
      origin.protocol === "https:" ||
      (origin.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(origin.hostname))
    )
  )
    throw new Error("Invalid application origin");
  if (new URL(issuer).protocol !== "https:")
    throw new Error("OIDC issuer must use HTTPS");
  const config = await oidc.discovery(
    new URL(issuer),
    clientId,
    clientSecret,
    undefined,
    transport ? { [oidc.customFetch]: transport } : undefined,
  );
  oidc.enableNonRepudiationChecks(config);
  const sessions = new Map();
  const pending = new Map();
  const secure = origin.protocol === "https:";
  const name = secure ? "__Host-flashboard-login" : "flashboard-login";
  const cookie = (id, age) =>
    `${name}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`;
  const idFrom = (request) =>
    (request.headers.get("cookie") || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith(name + "="))
      ?.slice(name.length + 1);
  const clean = (map) => {
    for (const [key, value] of map)
      if (value.expires <= Date.now()) map.delete(key);
  };
  const redirect = (url, value) =>
    new Response(null, {
      status: 303,
      headers: {
        Location: url,
        "Set-Cookie": value,
        "Cache-Control": "no-store",
      },
    });
  const failure = () =>
    Response.json(
      { error: { code: "LOGIN_FAILED" } },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  const end = async (id) => {
    const session = sessions.get(id);
    if (session) {
      session.ending = true;
      await onSessionEnd(session.principal);
      sessions.delete(id);
    }
  };
  return {
    endSession(principal) {
      return end(principal.loginSessionId);
    },
    isActive(principal) {
      const session = sessions.get(principal.loginSessionId);
      return !!session && !session.ending && session.expires > Date.now();
    },
    authenticate(request) {
      clean(sessions);
      const session = sessions.get(idFrom(request));
      return session && !session.ending ? session.principal : null;
    },
    async handle(request) {
      clean(sessions);
      clean(pending);
      const url = new URL(request.url);
      if (url.pathname === "/login" && request.method === "GET") {
        if (pending.size >= 1000)
          return new Response("Try again later", { status: 429 });
        const old = idFrom(request);
        try {
          await end(old);
        } catch {
          return new Response("Sign out unavailable; retry", { status: 503 });
        }
        pending.delete(old);
        const id = randomBytes(32).toString("hex");
        const verifier = oidc.randomPKCECodeVerifier();
        const state = oidc.randomState();
        const nonce = oidc.randomNonce();
        pending.set(id, {
          verifier,
          state,
          nonce,
          expires: Date.now() + 300000,
        });
        const destination = oidc.buildAuthorizationUrl(config, {
          redirect_uri: hostOrigin + "/callback",
          scope: "openid",
          state,
          nonce,
          code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
          code_challenge_method: "S256",
        });
        return redirect(destination.href, cookie(id, 300));
      }
      if (url.pathname === "/callback" && request.method === "GET") {
        const id = idFrom(request);
        const transaction = pending.get(id);
        pending.delete(id);
        if (!transaction) return failure();
        try {
          const tokens = await oidc.authorizationCodeGrant(config, url, {
            pkceCodeVerifier: transaction.verifier,
            expectedState: transaction.state,
            expectedNonce: transaction.nonce,
            idTokenExpected: true,
          });
          const claims = tokens.claims();
          if (!claims?.sub || sessions.size >= 1000) return failure();
          const sessionId = randomBytes(32).toString("hex");
          // The authorization file is keyed by issuer + subject, never email or browser tenant selection.
          sessions.set(sessionId, {
            principal: {
              issuer: claims.iss,
              subject: claims.sub,
              loginSessionId: sessionId,
              loginExpiresAt: Date.now() + 3600000,
            },
            expires: Date.now() + 3600000,
          });
          return redirect("/", cookie(sessionId, 3600));
        } catch {
          return failure();
        }
      }
      if (url.pathname === "/logout" && request.method === "POST") {
        if (request.headers.get("origin") !== hostOrigin)
          return new Response(null, { status: 403 });
        const id = idFrom(request);
        try {
          await end(id);
        } catch {
          return new Response("Sign out unavailable; retry", { status: 503 });
        }
        pending.delete(id);
        return redirect("/", cookie("", 0));
      }
      return new Response(null, { status: 404 });
    },
  };
}
