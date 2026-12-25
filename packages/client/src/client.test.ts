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

test("client deadline covers stalled headers and JSON body without replaying writes", async () => {
  const { createServer } = await import("node:http");
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (req.url?.includes("connections")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"id":');
    } else if (req.url?.includes("health")) {
      res.end('{"status":"ok"}');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as import("node:net").AddressInfo;
  const client = createClient({
    baseUrl: `http://127.0.0.1:${address.port}`,
    token: "private-token",
    timeoutMs: 200,
  });
  try {
    for (const operation of [
      () => client.listDatasets(),
      () =>
        client.createConnection({
          name: "private-name",
          connectionString: "private-uri",
        }),
    ]) {
      await assert.rejects(operation(), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, "REQUEST_TIMEOUT");
        assert.equal(error.status, 0);
        assert.ok(!JSON.stringify(error.toJSON()).includes("private"));
        return true;
      });
    }
    assert.equal(requests, 2);
    assert.deepEqual(await client.health(), { status: "ok" });
    assert.equal(requests, 3);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("client rejects invalid deadlines without echoing values", () => {
  for (const timeoutMs of [0, -1, 300001, 1.5, NaN, Infinity]) {
    assert.throws(
      () =>
        createClient({
          baseUrl: "http://example.test",
          token: "private",
          timeoutMs,
        }),
      (error: unknown) =>
        error instanceof ApiError && error.code === "INVALID_CLIENT_OPTIONS",
    );
  }
});

test("runtime API preserves server request ID in errors, routes own embed runs and never serializes AbortSignal", async () => {
  const id = "01234567-89ab-cdef-0123-456789abcdef";
  const requests: { url: string; init?: RequestInit }[] = [];
  const client = createClient({
    baseUrl: "https://api.test",
    token: "opaque",
    fetch: async (url, init) => {
      requests.push({ url: String(url), init });
      return Response.json(
        { error: { code: "QUERY_QUEUE_FULL", message: "Queue full" } },
        { status: 429, headers: { "X-Request-Id": id } },
      );
    },
  });
  const controller = new AbortController();
  await assert.rejects(
    client.queryChart("dash", "chart", [], { signal: controller.signal }),
    (e: unknown) =>
      e instanceof ApiError &&
      e.requestId === id &&
      e.toJSON().error.requestId === id,
  );
  assert.equal(requests[0]!.init?.signal, controller.signal);
  assert.deepEqual(JSON.parse(requests[0]!.init!.body as string), {
    filters: [],
  });
  await assert.rejects(client.cancelRun(id, "dash"));
  assert.equal(
    requests[1]!.url,
    `https://api.test/api/dashboards/dash/runs/${id}/cancel`,
  );
});

test("revision options reject legacy positional strings before making a request", () => {
  let requests = 0;
  const client = createClient({
    baseUrl: "http://example.test",
    token: "fixture",
    fetch: async () => {
      requests++;
      return Response.json({});
    },
  });
  assert.throws(
    () =>
      client.updateDashboard(
        "id",
        { title: "Title", charts: [] },
        "old-timestamp" as never,
      ),
    (e: unknown) =>
      e instanceof ApiError && e.code === "INVALID_CLIENT_OPTIONS",
  );
  assert.equal(requests, 0);
});
