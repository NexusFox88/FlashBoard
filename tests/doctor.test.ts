import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, createClient } from "@flash_board/client";
import { inputSchemaNameSchema } from "@flash_board/schema";
import { diagnoseService } from "../packages/cli/src/doctor.js";

test("doctor performs only ordered read-only service checks", async () => {
  const calls: string[] = [];
  const result = await diagnoseService({
    health: async () => {
      calls.push("health");
      return { status: "ok" };
    },
    listConnectors: async () => {
      calls.push("connectors");
      return [];
    },
    listInputSchemas: async () => {
      calls.push("schemas");
      return { names: [...inputSchemaNameSchema.options] };
    },
  });
  assert.deepEqual(calls, ["health", "connectors", "schemas"]);
  assert.deepEqual(result, {
    ok: true,
    checks: calls.map((stage) => ({ stage, passed: true })),
    writesPerformed: false,
    databaseExecuted: false,
  });
});

test("doctor identifies failing stages, stops subsequent checks and omits raw diagnostic values", async () => {
  for (const failure of ["health", "connectors", "schemas"]) {
    const calls: string[] = [];
    const check = (stage: string) => {
      calls.push(stage);
      if (stage === failure)
        throw new ApiError(401, "UNAUTHORIZED", "private-secret", {
          secret: "private-secret",
        });
    };
    await assert.rejects(
      diagnoseService({
        health: async () => {
          check("health");
          return { status: "ok" };
        },
        listConnectors: async () => {
          check("connectors");
          return [];
        },
        listInputSchemas: async () => {
          check("schemas");
          return { names: [...inputSchemaNameSchema.options] };
        },
      }),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, "DIAGNOSTIC_FAILED");
        assert.deepEqual(error.details, {
          stage: failure,
          checks: calls.slice(0, -1).map((stage) => ({ stage, passed: true })),
          cause: { code: "UNAUTHORIZED" },
          retry: [failure],
          writesPerformed: false,
        });
        assert.ok(!JSON.stringify(error.toJSON()).includes("private-secret"));
        return true;
      },
    );
    assert.equal(calls.at(-1), failure);
  }
});

test("doctor rejects successful HTTP responses with incompatible bodies without exposing them", async () => {
  for (const [stage, body] of [
    ["health", { status: "private-upstream-error" }],
    ["connectors", { message: "private-proxy-message" }],
    ["connectors", [{ id: "driver", schemes: [42] }]],
    ["schemas", { names: ["query"] }],
    ["schemas", null],
  ] as const) {
    const paths: string[] = [];
    const client = createClient({
      baseUrl: "http://unused.test",
      token: "private-token",
      fetch: async (url) => {
        const path = String(url).split("/").at(-1)!;
        paths.push(path);
        return Response.json(
          path === stage
            ? body
            : path === "health"
              ? { status: "ok" }
              : path === "connectors"
                ? [{ id: "driver", schemes: ["example"] }]
                : { names: [...inputSchemaNameSchema.options] },
        );
      },
    });
    await assert.rejects(diagnoseService(client), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      const details = error.details as {
        stage: string;
        cause: { code: string };
      };
      assert.equal(details.stage, stage);
      assert.equal(details.cause.code, "INVALID_RESPONSE");
      assert.ok(!JSON.stringify(error.toJSON()).includes("private"));
      return true;
    });
    assert.equal(paths.at(-1), stage);
  }
});

test("doctor accepts inventory entries without configured routes and additive response fields", async () => {
  const client = createClient({
    baseUrl: "http://unused.test",
    token: "test-token",
    fetch: async (url) =>
      Response.json(
        String(url).endsWith("/health")
          ? { status: "ok", version: "future" }
          : String(url).endsWith("/connectors")
            ? [{ id: "unconfigured-driver", schemes: [], capabilities: null }]
            : { names: [...inputSchemaNameSchema.options, "future-schema"] },
      ),
  });
  assert.equal((await diagnoseService(client)).ok, true);
});
