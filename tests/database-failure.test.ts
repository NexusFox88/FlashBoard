import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyFailure,
  failureDetails,
  DataSourceFailure,
} from "../apps/server/src/data/failure.js";
import { RoutingExecutor } from "../apps/server/src/data/registry.js";
import { ApiError } from "@flash_board/client";

test("database diagnostics use exact engine codes, redact details and never guess from messages", () => {
  for (const [engine, code, reason] of [
    ["postgres", "28P01", "authentication"],
    ["postgres", "42501", "permission"],
    ["postgres", "42703", "source_changed"],
    ["postgres", "57014", "cancelled"],
    ["mysql", "ER_QUERY_TIMEOUT", "timeout"],
    ["mysql", "ER_BAD_FIELD_ERROR", "source_changed"],
    ["clickhouse", "241", "resource_limit"],
    ["clickhouse", "516", "authentication"],
    ["trino", "TYPE_MISMATCH", "invalid_query"],
    ["trino", "EXCEEDED_TIME_LIMIT", "timeout"],
    ["custom", "ECONNRESET", "unavailable"],
    ["custom", "ERR_TLS_CERT_ALTNAME_INVALID", "tls"],
    ["custom", "42501", "unknown"],
    ["postgres", "constructor", "unknown"],
    ["constructor", "prototype", "unknown"],
  ]) {
    const failure = classifyFailure(engine, {
      code,
      message: "credential://secret SQL customer-data",
      detail: "private",
      stack: "private",
    });
    assert.equal(failure.reason, reason);
    const details = failureDetails(failure);
    assert.deepEqual(details, { reason, retryable: reason === "unavailable" });
    assert.ok(!JSON.stringify(failure).includes("private"));
    assert.ok(!String(failure).includes("secret"));
    assert.equal(
      new ApiError(422, "DATABASE_ERROR", "Database operation failed", details)
        .databaseFailure?.reason,
      reason,
    );
  }
  assert.equal(
    classifyFailure(
      "postgres",
      new Error("password authentication failed ECONNREFUSED"),
    ).reason,
    "unknown",
  );
  assert.equal(
    classifyFailure("trino", {
      cause: { code: "ECONNRESET", message: "private" },
    }).reason,
    "unavailable",
  );
  assert.equal(
    new ApiError(422, "DATABASE_ERROR", "old server").databaseFailure,
    undefined,
  );
  assert.equal(
    new ApiError(422, "DATABASE_ERROR", "bad details", {
      reason: "password",
      retryable: true,
    }).databaseFailure,
    undefined,
  );
});

for (const [engine, variable, schema] of [
  ["postgres", "TEST_DATABASE_URL", "public"],
  ["mssql", "TEST_MSSQL_URL", "dbo"],
  ["mysql", "TEST_MYSQL_URL", "flashboard_fixture"],
  ["mariadb", "TEST_MARIADB_URL", "flashboard_fixture"],
  ["tidb", "TEST_TIDB_URL", "flashboard_fixture"],
  ["clickhouse", "TEST_CLICKHOUSE_URL", "flashboard_fixture"],
  ["trino", "TEST_TRINO_URL", "default"],
]) {
  test(
    `real ${engine} missing source produces safe source_changed diagnostics`,
    { skip: !process.env[variable] },
    async () => {
      const url = new URL(process.env[variable]!);
      if (engine === "mysql" && process.env.TEST_MYSQL_PUBLIC_KEY_PATH)
        url.searchParams.set(
          "serverPublicKey",
          readFileSync(process.env.TEST_MYSQL_PUBLIC_KEY_PATH, "utf8"),
        );
      const credential = url.toString();
      const router = new RoutingExecutor(() => credential);
      const dataset = {
        id: "d",
        name: "Missing",
        connectionId: "c",
        schema,
        table: "flashboard_intentionally_absent_source",
        columns: ["missing"],
      };
      await assert.rejects(
        router.execute(credential, { datasetId: "d" }, dataset, []),
        (error) =>
          error instanceof DataSourceFailure &&
          error.reason === "source_changed" &&
          !String(error).includes("absent_source"),
      );
    },
  );
}
