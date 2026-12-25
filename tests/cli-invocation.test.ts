import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { mkdtemp, access, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { ApiError } from "@flash_board/client";
import { parseInvocation } from "../packages/cli/src/commands.js";

test("CLI grammar preserves positional stdin, aliases and paired revision checks", () => {
  for (const args of [
    [],
    ["help"],
    ["query", "-"],
    ["query", "validate", "-"],
    ["dashboard", "update", "id", "-", "--if-revision", "revision"],
    ["chart", "query", "id", "chart", "-"],
    ["chart", "page", "id", "chart", "0"],
    ["chart", "export", "id", "chart", "new.csv", "-"],
  ])
    assert.deepEqual(parseInvocation(args), args);
  assert.throws(
    () => parseInvocation(["dashboard", "update", "id", "-"]),
    (e: unknown) => e instanceof ApiError && e.code === "PRECONDITION_REQUIRED",
  );
  assert.deepEqual(parseInvocation(["dataset", "list"]), ["datasets", "list"]);
  assert.deepEqual(parseInvocation(["dashboards", "validate", "-"]), [
    "dashboard",
    "validate",
    "-",
  ]);
  for (const args of [
    ["query", "validate"],
    ["dashboard", "update", "id", "-", "--if-revision"],
    ["dashboard", "update", "id", "-", "--if-revison", "private-value"],
    ["chart", "page", "id", "chart"],
    ["connections", "delete", ""],
    ["help", "private-value"],
    ["unknown-private-command"],
  ])
    assert.throws(
      () => parseInvocation(args),
      (e: unknown) =>
        e instanceof ApiError &&
        e.code === "USAGE_ERROR" &&
        !JSON.stringify(e.toJSON()).includes("private"),
    );
});

test("compiled CLI rejects extra mutation arguments before network, input reads or local writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-invocation-"));
  const run = promisify(execFile);
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.setHeader("Content-Type", "application/json");
    res.end('{"deleted":true,"id":"id"}');
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const env = {
    ...process.env,
    FLASHBOARD_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    FLASHBOARD_TOKEN: "",
    FLASHBOARD_ADMIN_TOKEN: "test-admin-".repeat(4),
    ADMIN_TOKEN: "",
  };
  const cli = resolve("packages/cli/dist/index.js");
  const target = join(dir, "must-not-exist");
  const cases = [
    ["connections", "delete", "id", "--dry-run"],
    ["datasets", "delete", "id", "--dry-run"],
    ["dashboard", "delete", "id", "--dry-run"],
    ["dashboard", "revoke-embeds", "id", "--dry-run", "extra"],
    ["connections", "create", "private-missing-input", "extra"],
    ["connections", "update", "id", "private-missing-input", "extra"],
    ["datasets", "create", "private-missing-input", "extra"],
    ["datasets", "update", "id", "private-missing-input", "extra"],
    ["dashboard", "create", "private-missing-input", "extra"],
    [
      "dashboard",
      "update",
      "id",
      "private-missing-input",
      "--if-revison",
      "private-revision",
    ],
    ["embed", "id", "private-missing-input", "extra"],
    ["connect", "name", "private-connection-string"],
    ["init", target, "extra"],
    ["health", "extra"],
  ];
  try {
    for (const args of cases) {
      await assert.rejects(
        run(process.execPath, [cli, ...args], { env }),
        (e: unknown) => {
          const error = e as { code: number; stdout: string; stderr: string };
          assert.equal(error.code, 1);
          assert.equal(error.stdout, "");
          const output = JSON.parse(error.stderr);
          assert.equal(output.error.code, "USAGE_ERROR");
          assert.ok(!error.stderr.includes("private"));
          assert.ok(output.error.details.usage.startsWith("flashboard "));
          return true;
        },
      );
    }
    assert.equal(requests, 0);
    await assert.rejects(access(target));
    const valid = await run(
      process.execPath,
      [cli, "dashboard", "delete", "id"],
      { env },
    );
    assert.deepEqual(JSON.parse(valid.stdout), { deleted: true, id: "id" });
    assert.equal(requests, 1);
    // Grammar errors stay actionable even before credentials have been configured.
    await assert.rejects(
      run(process.execPath, [cli, "connections", "delete", "id", "extra"], {
        env: { ...env, FLASHBOARD_ADMIN_TOKEN: "" },
      }),
      (e: unknown) =>
        JSON.parse((e as { stderr: string }).stderr).error.code ===
        "USAGE_ERROR",
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLI reports installed version offline without credentials or environment disclosure", async () => {
  const run = promisify(execFile);
  const pkg = JSON.parse(
    await readFile(resolve("packages/cli/package.json"), "utf8"),
  );
  const env = {
    ...process.env,
    FLASHBOARD_URL: "invalid-private-url",
    FLASHBOARD_ADMIN_TOKEN: "",
    ADMIN_TOKEN: "",
    FLASHBOARD_TOKEN: "",
    FLASHBOARD_CONNECTION_STRING: "private-database-secret",
  };
  for (const command of ["version", "--version"]) {
    const result = await run(
      process.execPath,
      [resolve("packages/cli/dist/index.js"), command],
      { env },
    );
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), {
      name: pkg.name,
      version: pkg.version,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    });
    assert.ok(!result.stdout.includes("private"));
  }
  assert.throws(
    () => parseInvocation(["--version", "extra"]),
    (e: unknown) => e instanceof ApiError && e.code === "USAGE_ERROR",
  );
});

test("CLI deadline rejects invalid configuration before requests and never replays timed-out mutations", async () => {
  const run = promisify(execFile);
  let requests = 0;
  const server = createServer(() => {
    requests++;
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const cli = resolve("packages/cli/dist/index.js");
  const env = {
    ...process.env,
    FLASHBOARD_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    FLASHBOARD_TOKEN: "",
    FLASHBOARD_ADMIN_TOKEN: "test-admin-".repeat(4),
  };
  try {
    for (const value of [
      "0",
      "300001",
      "1e3",
      "",
      "private-invalid-value",
      " 100",
    ]) {
      await assert.rejects(
        run(process.execPath, [cli, "health"], {
          env: { ...env, FLASHBOARD_TIMEOUT_MS: value },
          timeout: 5000,
        }),
        (error: unknown) => {
          const output = (error as { stderr: string }).stderr;
          assert.equal(JSON.parse(output).error.code, "USAGE_ERROR");
          assert.ok(!output.includes("private"));
          return true;
        },
      );
    }
    assert.equal(requests, 0);
    await assert.rejects(
      run(process.execPath, [cli, "dashboard", "delete", "id"], {
        env: { ...env, FLASHBOARD_TIMEOUT_MS: "200" },
        timeout: 5000,
      }),
      (error: unknown) => {
        assert.equal(
          JSON.parse((error as { stderr: string }).stderr).error.code,
          "REQUEST_TIMEOUT",
        );
        return true;
      },
    );
    assert.equal(requests, 1);
    const offline = await run(process.execPath, [cli, "version"], {
      env: { ...env, FLASHBOARD_TIMEOUT_MS: "invalid" },
    });
    assert.equal(JSON.parse(offline.stdout).name, "@flash_board/cli");
    assert.equal(requests, 1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
