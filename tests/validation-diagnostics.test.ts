import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  dashboardInputSchema,
  querySchema,
  validationIssues,
  validationIssuesSchema,
} from "@flash_board/schema";
import { ApiError } from "@flash_board/client";

const query = {
  datasetId: "d",
  metrics: [{ field: "amount", op: "sum" as const, as: "total" }],
};
function diagnostics(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  assert.equal(result.success, false);
  if (result.success) throw new Error("Expected invalid fixture");
  return validationIssues(result.error);
}

test("authoring diagnostics locate nested semantic errors and duplicate identifiers", () => {
  const input = {
    title: "Dashboard",
    charts: [
      {
        id: "total",
        title: "A",
        type: "metric",
        query: {
          ...query,
          aggregateWhere: {
            any: [
              { field: "total", op: "gt", value: 0 },
              { all: [{ field: "missing", op: "eq", value: 1 }] },
            ],
          },
        },
      },
      {
        id: "total",
        title: "B",
        type: "bar",
        x: "country",
        series: [{ field: "total" }, { field: "total" }],
        query,
      },
    ],
  };
  const issues = diagnostics(dashboardInputSchema, input);
  assert.deepEqual(issues.map((i) => i.pointer).sort(), [
    "/charts/0/query/aggregateWhere/any/1/all/0/field",
    "/charts/1/id",
    "/charts/1/series/1/field",
  ]);
  assert.ok(issues.every((issue) => issue.code === "custom"));
  const missing = diagnostics(querySchema, {
    datasetId: "d",
    metrics: [{ op: "sum", as: "total" }],
  });
  assert.equal(missing[0].pointer, "/metrics/0/field");
  // Repairing only the reported fields makes the same document valid.
  assert.ok("aggregateWhere" in input.charts[0].query);
  input.charts[0].query.aggregateWhere.any[1].all![0].field = "total";
  input.charts[1].id = "comparison";
  input.charts[1].series!.pop();
  assert.ok(dashboardInputSchema.safeParse(input).success);
});

test("diagnostics are bounded, redact unknown key names, and escape JSON pointers", () => {
  const secret = "never-echo-this-credential";
  const unknown = diagnostics(querySchema, {
    datasetId: "d",
    [secret]: secret,
  });
  assert.equal(unknown[0].code, "unrecognized_keys");
  assert.ok(!JSON.stringify(unknown).includes(secret));
  const nested = diagnostics(z.object({ "a/b~c": z.array(z.string()) }), {
    "a/b~c": [42],
  });
  assert.equal(nested[0].pointer, "/a~1b~0c/0");
  assert.deepEqual(nested[0].path, ["a/b~c", 0]);
  const many = diagnostics(z.array(z.number()), Array(2000).fill(secret));
  assert.equal(many.length, 51);
  assert.equal(many[50].code, "issues_truncated");
  assert.ok(validationIssuesSchema.safeParse(many).success);
  assert.ok(JSON.stringify(many).length < 15000);
  assert.ok(!JSON.stringify(many).includes(secret));
});

test("client validation diagnostics reject malformed or legacy details without changing error serialization", () => {
  const issues = diagnostics(querySchema, { datasetId: "d", offset: 1 });
  const error = new ApiError(
    400,
    "VALIDATION_ERROR",
    "Invalid request",
    issues,
  );
  assert.deepEqual(error.validationIssues, issues);
  assert.deepEqual(error.toJSON().error.details, issues);
  assert.equal(
    new ApiError(400, "OTHER", "", issues).validationIssues,
    undefined,
  );
  assert.equal(
    new ApiError(400, "VALIDATION_ERROR", "", [{ path: [], message: "Legacy" }])
      .validationIssues,
    undefined,
  );
  assert.equal(
    new ApiError(400, "VALIDATION_ERROR", "", Array(52).fill(issues[0]))
      .validationIssues,
    undefined,
  );
});
