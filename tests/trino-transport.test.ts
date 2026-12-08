import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  runTrinoStatement,
  TrinoExecutor,
} from "../apps/server/src/data/trino.js";

const uri = "trino://reader@localhost:8080/catalog";
test("Trino pagination, transient retries and exact numeric values", async () => {
  const seen: string[] = [];
  let calls = 0;
  const result = await runTrinoStatement(uri, "SELECT 1", {
    fetch: async (url, init) => {
      seen.push(`${init!.method} ${url}`);
      assert.equal(new Headers(init!.headers).get("X-Trino-Time-Zone"), "UTC");
      if (++calls === 1) return new Response(null, { status: 503 });
      if (calls === 2)
        return Response.json({
          nextUri: "http://localhost:8080/v1/statement/queued/1",
        });
      return new Response(
        '{"columns":[{"name":"id","type":"bigint"},{"name":"amount","type":"decimal(38,9)"}],"data":[[9007199254740993,12345678901234567890.123456789]]}',
      );
    },
  });
  assert.equal(seen.length, 3);
  assert.match(seen[2], /^GET/);
  assert.deepEqual(result.rows, [
    ["9007199254740993", "12345678901234567890.123456789"],
  ]);
});

test("Trino blocks external continuation, bounds results and cancels redacted failures", async () => {
  for (const bad of [
    { nextUri: "https://foreign.example/v1/statement/secret" },
    { nextUri: "http://user:password@localhost:8080/v1/statement/secret" },
    { nextUri: "http://localhost:8080/admin" },
    { error: { message: "sensitive SQL and secret" } },
    {
      columns: [{ name: "n", type: "bigint" }],
      data: Array.from({ length: 10001 }, () => [1]),
    },
  ]) {
    const methods: string[] = [];
    await assert.rejects(
      runTrinoStatement(uri, "SELECT 1", {
        fetch: async (url, init) => {
          assert.equal(new URL(String(url)).origin, "http://localhost:8080");
          methods.push(init!.method!);
          return Response.json(
            methods.length === 1
              ? { nextUri: "http://localhost:8080/v1/statement/queued/1" }
              : bad,
          );
        },
      }),
      (e: unknown) =>
        /Database operation failed/.test(String(e)) &&
        !String(e).includes("secret"),
    );
    assert.deepEqual(methods, ["POST", "GET", "DELETE"]);
  }
  await assert.rejects(
    runTrinoStatement(uri, "SELECT 1", {
      maxBytes: 16,
      fetch: async () => new Response("x".repeat(17)),
    }),
    /Database operation failed/,
  );
});

test("Trino actual HTTP deadline cancels a pending query; redirects are denied", async () => {
  let mode = "deadline";
  let cancelled = false;
  const server = createServer((req, res) => {
    if (req.method === "DELETE") {
      cancelled = true;
      res.end("{}");
    } else if (mode === "redirect") {
      res.writeHead(307, { Location: "/not-allowed" });
      res.end();
    } else if (req.method === "POST")
      res.end(
        JSON.stringify({
          nextUri: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/statement/queued/1`,
        }),
      );
    // Intentionally leave the GET pending until the caller's deadline aborts it.
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = `trino://reader@127.0.0.1:${(server.address() as AddressInfo).port}/catalog`;
  try {
    await assert.rejects(
      runTrinoStatement(address, "SELECT 1", { timeoutMs: 200 }),
      /Database operation failed/,
    );
    assert.equal(cancelled, true);
    mode = "redirect";
    await assert.rejects(
      runTrinoStatement(address, "SELECT 1"),
      /Database operation failed/,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("Trino URI validation refuses plaintext passwords and arbitrary options", () => {
  const executor = new TrinoExecutor();
  for (const invalid of [
    "trino://u:secret@host/catalog",
    "trino://u@host/",
    "trino://u@host/catalog?session=secret",
    "trino://u@host/catalog#secret",
    "trinos://u%0Asecret@host/catalog",
  ])
    assert.throws(
      () => executor.validateConnection(invalid),
      (e) => !String(e).includes("secret"),
    );
  executor.validateConnection("trinos://reader:password@host/catalog");
});

test("Trino exposes only allowlisted error reasons, never server error text", async () => {
  const { DataSourceFailure } = await import(
    "../apps/server/src/data/failure.js"
  );
  for (const [status, body, reason] of [
    [401, null, "authentication"],
    [403, null, "permission"],
    [
      200,
      {
        error: {
          errorName: "TABLE_NOT_FOUND",
          message: "private table and credentials",
        },
      },
      "source_changed",
    ],
    [
      200,
      { error: { errorName: "TYPE_MISMATCH", message: "private SQL" } },
      "invalid_query",
    ],
    [
      200,
      { error: { errorName: "secret-token", message: "PERMISSION_DENIED" } },
      "unknown",
    ],
  ] as const) {
    await assert.rejects(
      runTrinoStatement(uri, "SELECT 1", {
        fetch: async () => Response.json(body, { status }),
      }),
      (e) =>
        e instanceof DataSourceFailure &&
        e.reason === reason &&
        !JSON.stringify(e).includes("private") &&
        !String(e).includes("secret"),
    );
  }
});
