import assert from "node:assert/strict";
import { test } from "node:test";
import { requestConnector } from "./transport.mjs";

const python = process.env.CONNECTOR_PYTHON;
if (!python)
  throw new Error(
    "Set CONNECTOR_PYTHON to the isolated upstream Python executable",
  );
const inventory = { version: 1, operation: "inventory" };

test("actual worker returns upstream inventory", async () => {
  const result = await requestConnector(python, inventory);
  assert.ok(
    result.connectors.some(
      (item) => item.engine === "duckdb" && item.drivers.length,
    ),
  );
});
test("deadline kills and reaps worker", async () => {
  await assert.rejects(requestConnector(python, inventory, { timeoutMs: 1 }), {
    code: "TIMEOUT",
  });
});
test("cancellation kills worker and retains redacted error", async () => {
  const controller = new AbortController();
  const pending = requestConnector(python, inventory, {
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(pending, { code: "CANCELLED" });
});
test("bad executable and credentials do not escape in errors", async () => {
  await assert.rejects(
    requestConnector("/nonexistent/private-path", inventory),
    { code: "WORKER_FAILED" },
  );
  await assert.rejects(
    requestConnector(python, {
      version: 1,
      operation: "test",
      credential: "unknown://secret:password@host",
    }),
    { code: "CONNECTOR_NOT_FOUND", message: "CONNECTOR_NOT_FOUND" },
  );
});
test("oversized requests are rejected before spawning", async () => {
  await assert.rejects(
    requestConnector(python, { credential: "x".repeat(1024 * 1024) }),
    { code: "INVALID_REQUEST" },
  );
});

test("oversized and malformed worker output is rejected", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const directory = await mkdtemp(join(tmpdir(), "flashboard-worker-output-"));
  try {
    const executable = join(directory, "fixture");
    await writeFile(
      executable,
      `#!${process.execPath}\nprocess.stdin.resume(); process.stdout.write("x".repeat(17 * 1024 * 1024));\n`,
      { mode: 0o700 },
    );
    await assert.rejects(requestConnector(executable, inventory), {
      code: "RESULT_TOO_LARGE",
    });
    await writeFile(
      executable,
      `#!${process.execPath}\nprocess.stdin.resume(); process.stdout.write('{"version":1,"error":{"code":"private-credential"}}');\n`,
      { mode: 0o700 },
    );
    await assert.rejects(requestConnector(executable, inventory), {
      code: "INVALID_RESPONSE",
      message: "INVALID_RESPONSE",
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
