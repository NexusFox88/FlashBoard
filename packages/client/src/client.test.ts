import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, ApiError } from "./index.ts";

test("scoped chart request encodes identifiers and uses refreshed credentials", async () => {
  let token = "first";
  const requests: { url: string; init?: RequestInit }[] = [];
  const client = createClient({
    baseUrl: "http://example.test/",
    token: () => token,
    fetch: async (url, init) => {
      requests.push({ url: String(url), init });
      return Response.json({
        columns: [],
        rows: [],
        rowCount: 0,
        truncated: false,
      });
    },
  });
  token = "refreshed";
  await client.queryChart("dashboard/a", "chart/b", [
    { field: "country", op: "eq", value: "US" },
  ]);
  assert.equal(
    requests[0].url,
    "http://example.test/api/dashboards/dashboard%2Fa/charts/chart%2Fb/query",
  );
  assert.equal(
    (requests[0].init?.headers as Record<string, string>).Authorization,
    "Bearer refreshed",
  );
  assert.deepEqual(JSON.parse(requests[0].init?.body as string), {
    filters: [{ field: "country", op: "eq", value: "US" }],
  });
  assert.equal(requests[0].init?.redirect, "error");
});
test("API errors preserve structured codes", async () => {
  const client = createClient({
    baseUrl: "http://example.test",
    token: "secret",
    fetch: async () =>
      Response.json(
        { error: { code: "FORBIDDEN", message: "Access denied" } },
        { status: 403 },
      ),
  });
  await assert.rejects(
    client.listConnections(),
    (error) =>
      error instanceof ApiError &&
      error.status === 403 &&
      error.code === "FORBIDDEN",
  );
});
test("network errors do not echo underlying credential-bearing request messages", async () => {
  const client = createClient({
    baseUrl: "http://example.test",
    token: "private",
    fetch: async () => {
      throw new Error("private credential in adapter error");
    },
  });
  await assert.rejects(
    client.health(),
    (error) =>
      error instanceof ApiError &&
      error.code === "NETWORK_ERROR" &&
      !error.message.includes("private"),
  );
});

test("dashboard reads use POST so browsers send Origin for scoped authorization", async () => {
  let request: { url: string; method?: string } | undefined;
  const client = createClient({
    baseUrl: "http://example.test",
    token: "scoped",
    fetch: async (url, init) => {
      request = { url: String(url), method: init?.method };
      return Response.json({ id: "one" });
    },
  });
  await client.getDashboard("one");
  assert.deepEqual(request, {
    url: "http://example.test/api/dashboards/one/read",
    method: "POST",
  });
});
