import { test } from "node:test";
import assert from "node:assert/strict";
import { createAuthenticatedSessionHandler } from "../packages/cli/templates/authenticated-session.mjs";
const origin = "https://app.example";
const request = (headers = {}, method = "POST") =>
  new Request(`${origin}/api/session?tenant=attacker`, {
    method,
    headers: { Origin: origin, ...headers },
    ...(method === "POST"
      ? {
          body: JSON.stringify({
            dashboardId: "other",
            rowFilters: [],
            permissions: { details: true, exportCsv: true },
          }),
        }
      : {}),
  });
test("authenticated adapter rechecks trusted identity and policy and ignores browser grants", async () => {
  let user = "alpha";
  const grants = [];
  const handler = createAuthenticatedSessionHandler({
    hostOrigin: origin,
    authenticate: async () => user && { tenantId: user },
    authorize: async (principal) => ({
      dashboardId: "report",
      permissions: { filters: true },
      quotaKey: `tenant:${principal.tenantId}`,
      accessKey: `login:${principal.tenantId}`,
      rowFilters: [{ field: "tenant_id", op: "eq", value: principal.tenantId }],
    }),
    issue: async (grant) => {
      grants.push(grant);
      return {
        url: "https://charts.example/embed/report#token=scoped",
        expiresAt: "2030-01-01T00:00:00Z",
        token: "do-not-return-separately",
      };
    },
  });
  for (const tenant of ["alpha", "beta"]) {
    user = tenant;
    const response = await handler(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(Object.keys(await response.json()).sort(), [
      "expiresAt",
      "url",
    ]);
    assert.deepEqual(grants.at(-1), {
      dashboardId: "report",
      permissions: { filters: true },
      quotaKey: `tenant:${tenant}`,
      accessKey: `login:${tenant}`,
      rowFilters: [{ field: "tenant_id", op: "eq", value: tenant }],
    });
  }
  user = null;
  assert.equal((await handler(request())).status, 401);
  assert.equal(grants.length, 2);
});
test("adapter denies wrong methods/origins, denied access and missing policy before signing", async () => {
  let authCalls = 0;
  let grant = null;
  const handler = createAuthenticatedSessionHandler({
    hostOrigin: origin,
    authenticate: () => {
      authCalls++;
      return { id: "user" };
    },
    authorize: () => grant,
    issue: () => assert.fail("must not sign"),
  });
  assert.equal((await handler(request({}, "GET"))).status, 405);
  assert.equal(
    (await handler(request({ Origin: "https://other.example" }))).status,
    403,
  );
  assert.equal(authCalls, 0);
  assert.equal((await handler(request())).status, 403);
  grant = { dashboardId: "report" };
  assert.equal((await handler(request())).status, 500);
});
test("adapter redacts authentication, policy and signing failures", async () => {
  for (const stage of ["authenticate", "authorize", "issue"]) {
    const options = {
      hostOrigin: origin,
      authenticate: () => ({}),
      authorize: () => ({ dashboardId: "report", rowFilters: [] }),
      issue: () => ({}),
    };
    options[stage] = () => {
      throw new Error("private-secret");
    };
    const response =
      await createAuthenticatedSessionHandler(options)(request());
    assert.equal(response.status, 503);
    assert.ok(!(await response.text()).includes("private"));
  }
});
