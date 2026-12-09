import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, access, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { upstreamFromEnvironment } from "../apps/server/src/upstream-config.js";
import { createServer } from "../apps/server/src/index.js";

test("upstream environment config is explicit, bounded and redacts inputs", () => {
  assert.equal(upstreamFromEnvironment({}), undefined);
  assert.deepEqual(
    upstreamFromEnvironment({
      DATA_EXECUTOR: "upstream",
      UPSTREAM_PYTHON: "/runtime/python",
    }),
    { python: "/runtime/python", schemas: [null], timeoutMs: 30000 },
  );
  for (const env of [
    { DATA_EXECUTOR: "typo-secret" },
    { UPSTREAM_PYTHON: "/secret/path" },
    { DATA_EXECUTOR: "upstream", UPSTREAM_PYTHON: "secret-relative" },
    {
      DATA_EXECUTOR: "upstream",
      UPSTREAM_PYTHON: "/python",
      UPSTREAM_SCHEMAS: "secret-invalid-json",
    },
    {
      DATA_EXECUTOR: "upstream",
      UPSTREAM_PYTHON: "/python",
      UPSTREAM_SCHEMAS: "[]",
    },
    {
      DATA_EXECUTOR: "upstream",
      UPSTREAM_PYTHON: "/python",
      UPSTREAM_TIMEOUT_MS: "120001",
    },
  ])
    assert.throws(
      () => upstreamFromEnvironment(env),
      (error: unknown) =>
        error instanceof Error && !error.message.includes("secret"),
    );
});

test("missing upstream runtime fails before creating metadata", async () => {
  const directory = await mkdtemp(
    join(tmpdir(), "flashboard-startup-runtime-"),
  );
  const dataDir = join(directory, "metadata");
  try {
    await assert.rejects(
      createServer({
        adminToken: randomBytes(32).toString("hex"),
        tokenSecret: randomBytes(32).toString("hex"),
        connectionKey: randomBytes(32).toString("base64"),
        dataDir,
        upstream: {
          python: join(directory, "missing-secret-executable"),
          schemas: [null],
          timeoutMs: 1000,
        },
      }),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes("could not start") &&
        !error.message.includes("missing-secret"),
    );
    await assert.rejects(access(dataDir));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
