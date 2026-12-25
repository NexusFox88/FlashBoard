/**
 * Framework-neutral backend adapter. Mount only on your session route.
 * authenticate and authorize must consult trusted application state on EVERY request.
 * issue receives only the resulting server-side grant, never browser policy JSON.
 */
export function createAuthenticatedSessionHandler({
  hostOrigin,
  authenticate,
  authorize,
  issue,
}) {
  const origin = new URL(hostOrigin);
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.origin !== hostOrigin ||
    [authenticate, authorize, issue].some((fn) => typeof fn !== "function")
  )
    throw new Error("Invalid session handler configuration");
  const reply = (status, body, headers = {}) =>
    Response.json(body, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...headers,
      },
    });
  const fail = (status, code) => reply(status, { error: { code } });
  return async (request) => {
    if (request.method !== "POST")
      return reply(
        405,
        { error: { code: "METHOD_NOT_ALLOWED" } },
        { Allow: "POST" },
      );
    if (request.headers.get("Origin") !== hostOrigin)
      return fail(403, "ORIGIN_DENIED");
    try {
      const principal = await authenticate(request);
      if (principal == null) return fail(401, "LOGIN_REQUIRED");
      // No request body or query is passed into authorization or signing.
      const grant = await authorize(principal);
      if (grant == null) return fail(403, "ACCESS_DENIED");
      if (
        typeof grant.dashboardId !== "string" ||
        !grant.dashboardId ||
        !Array.isArray(grant.rowFilters)
      )
        return fail(500, "INVALID_SESSION_POLICY");
      if (
        grant.identity !== undefined &&
        (!grant.identity ||
          typeof grant.identity !== "object" ||
          Array.isArray(grant.identity))
      )
        return fail(500, "INVALID_SESSION_POLICY");
      if (
        grant.accessKey !== undefined &&
        (typeof grant.accessKey !== "string" ||
          !grant.accessKey.length ||
          grant.accessKey.length > 128)
      )
        return fail(500, "INVALID_SESSION_POLICY");
      if (
        grant.quotaKey !== undefined &&
        (typeof grant.quotaKey !== "string" ||
          !grant.quotaKey.length ||
          grant.quotaKey.length > 128)
      )
        return fail(500, "INVALID_SESSION_POLICY");
      const session = await issue({
        dashboardId: grant.dashboardId,
        ...(grant.accessKey === undefined
          ? {}
          : { accessKey: grant.accessKey }),
        rowFilters: grant.rowFilters,
        ...(grant.permissions === undefined
          ? {}
          : { permissions: grant.permissions }),
        ...(grant.quotaKey === undefined ? {} : { quotaKey: grant.quotaKey }),
        ...(grant.identity === undefined ? {} : { identity: grant.identity }),
      });
      // Do not return the separate token, upstream diagnostics or application identity.
      return reply(200, { url: session.url, expiresAt: session.expiresAt });
    } catch {
      return fail(503, "SESSION_UNAVAILABLE");
    }
  };
}
