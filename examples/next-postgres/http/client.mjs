import assert from "node:assert/strict";
import { createClient } from "@flash_board/client";
import { createViewerClient } from "@flash_board/client/viewer";

const {
  BI_URL: baseUrl,
  ISSUER,
  DASHBOARD: id,
  GRANT,
  APP_ORIGIN: origin,
} = process.env;
const issuer = createClient({ baseUrl, token: ISSUER });
const grant = await issuer.createEmbed(id, {
  expiresIn: 120,
  allowedOrigins: [origin],
  rowFilters: [{ field: "tenant", op: "eq", value: "acme" }],
  permissions: { filters: true, analytics: JSON.parse(GRANT) },
});
const viewer = createViewerClient({
  baseUrl,
  token: grant.token,
  fetch: (url, options) =>
    fetch(url, { ...options, headers: { ...options.headers, Origin: origin } }),
});
try {
  const { viewId, metrics } = await viewer.analyticsCatalog(id);
  assert.deepEqual(
    metrics.map((m) => m.id),
    ["revenue"],
  );
  const data = await viewer.queryAnalytics(id, {
    viewId,
    metrics: ["revenue"],
    dimensions: ["country"],
  });
  assert.equal(data.truncated, false);
  assert.deepEqual(
    Object.fromEntries(data.rows.map((r) => [r.country, Number(r.revenue)])),
    { GB: 1400, US: 2600 },
  );
  for (const [action, body, from, status, code] of [
    ["catalog", {}, "https://other.example", 403, "ORIGIN_DENIED"],
    ["query", { viewId, metrics: [] }, origin, 400, "INVALID_ANALYTICS_QUERY"],
    [
      "query",
      { viewId, metrics: ["unknown"] },
      origin,
      403,
      "ANALYTICS_DENIED",
    ],
  ]) {
    const response = await fetch(
      `${baseUrl}/api/dashboards/${encodeURIComponent(id)}/analytics/${action}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${grant.token}`,
          Origin: from,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    assert.equal(response.status, status);
    assert.ok(response.headers.get("x-request-id"));
    assert.equal((await response.json()).error.code, code);
  }
} finally {
  for (const expected of [1, 0]) {
    const result = await issuer.revokeEmbedSessions(id, {
      sessionId: grant.sessionId,
    });
    assert.equal(result.revoked, expected);
  }
}
await assert.rejects(viewer.analyticsCatalog(id), { status: 403 });
console.log("Node · GB 1400 · US 2600 · revoked 403");
