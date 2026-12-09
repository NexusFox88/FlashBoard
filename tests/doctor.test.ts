import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "@flashboard/client";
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
      return { names: [] };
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
          return { names: [] };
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
