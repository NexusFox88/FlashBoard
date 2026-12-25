import { test } from "node:test";
import assert from "node:assert/strict";
import { releaseFixture } from "./project-release-fixture.mjs";
import { readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test(
  "G10: CLI and MCP agree on viewer-scoped business checks and publication is blocked on 1 or 2",
  { skip: !process.env.SQL_PYTHON },
  async (t) => {
    const f = await releaseFixture();
    t.after(f.dispose);
    const checks = f.local("acceptance.json");
    const spec = {
      id: "order-amount",
      asset: "dashboard.one",
      chart: "total",
      session: "primary",
      context: "fixture",
      kind: "amount",
      field: "revenue",
      expected: "240",
    };
    await writeFile(checks, JSON.stringify({ version: 1, cases: [spec] }));
    const contextPath = join(f.dir, "context.json");
    const env = {
      PATH: process.env.PATH,
      FLASHBOARD_URL: f.baseUrl,
      FLASHBOARD_TEST_CONTEXT: contextPath,
    };
    const run = async (code) => {
      const output = await promisify(execFile)(
        process.execPath,
        [resolve("packages/cli/dist/index.js"), "test"],
        { cwd: f.dir, env },
      ).catch((e) => e);
      assert.equal(output.code ?? 0, code, output.stderr);
      return JSON.parse(output.stdout);
    };
    const missing = await run(2);
    assert.equal(missing.failures[0].path, "FLASHBOARD_TEST_CONTEXT");
    assert.match(missing.failures[0].hint, /0600/);
    assert.ok(!JSON.stringify(missing).includes(contextPath));
    const invalid = { ...spec, expected: "private-invalid-value" };
    await writeFile(checks, JSON.stringify({ version: 1, cases: [invalid] }));
    const malformed = await run(2);
    assert.equal(malformed.failures[0].id, spec.id);
    assert.equal(malformed.failures[0].asset, spec.asset);
    assert.equal(
      malformed.failures[0].path,
      "acceptance.json.cases.0.expected",
    );
    assert.match(malformed.failures[0].hint, /decimal/);
    assert.ok(!JSON.stringify(malformed).includes("private-invalid-value"));
    await writeFile(
      checks,
      JSON.stringify({ version: 1, cases: [spec, spec] }),
    );
    assert.equal((await run(2)).failures[0].path, "acceptance.json.cases.1.id");
    await writeFile(checks, JSON.stringify({ version: 1, cases: [spec] }));
    const receipt = await f.preview();
    const context = {
      snapshot: "sealed-example-1",
      identity: "viewer",
      tenant: "alpha",
      currency: "USD",
      timezone: "UTC",
      window: "all",
      grain: "total",
    };
    const session = await f.session();
    const data = {
      environment: "test",
      expected: { fixture: context },
      sessions: {
        primary: { context, token: session.token, origin: f.baseUrl },
      },
    };
    const save = async () =>
      writeFile(contextPath, JSON.stringify(data), { mode: 0o600 });
    const renewal = join(f.dir, "renewed.json");
    await writeFile(
      join(f.dir, "renew-options.json"),
      JSON.stringify({
        expectedVersion: 1,
        dashboardId: f.boards[0].id,
        validation: { [f.ds.id]: { identity: { tenant: "alpha" } } },
      }),
    );
    await f.cli(f.editor.token, [
      "drafts",
      "project-preview",
      receipt.draftId,
      "renew-options.json",
      renewal,
    ]);
    delete data.sessions.primary.token;
    data.sessions.primary.sessionFile = renewal;
    await save();
    assert.equal((await run(0)).passed, 1);
    const peer = new Client({ name: "test-example", version: "1.0.0" });
    await peer.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve("packages/cli/dist/index.js"), "mcp"],
        cwd: f.dir,
        env: { ...env, FLASHBOARD_TOKEN: f.editor.token },
        stderr: "pipe",
      }),
    );
    t.after(() => peer.close());
    const check = async () =>
      (await peer.callTool({ name: "flashboard_test", arguments: {} }))
        .structuredContent.result;
    assert.equal((await check()).passed, 1);
    const args = ["apply", "test", "review.json", receipt.sha256];
    const block = async (code, expectedReport) => {
      await assert.rejects(f.cli(f.publisher.token, args, env), (e) => {
        const report = JSON.parse(e.stdout);
        if (expectedReport) assert.deepEqual(report, expectedReport);
        return e.code === code && report.exitCode === code;
      });
      assert.equal((await f.admin.listReleases()).length, 0);
    };
    data.sessions.primary.sessionFile = join(f.dir, "file-not-to-disclose");
    await save();
    const stale = await run(2);
    assert.equal(stale.failures[0].path, "session.sessionFile");
    assert.match(stale.summary, /order-amount.*session.sessionFile/);
    assert.ok(!JSON.stringify(stale).includes("file-not-to-disclose"));
    assert.deepEqual(await check(), stale);
    await block(2, stale);
    delete data.sessions.primary.sessionFile;
    data.sessions.primary.token = "synthetic-invalid-grant";
    await save();
    const denied = await run(2);
    assert.equal(denied.failures[0].path, "session.dashboard");
    assert.match(denied.failures[0].hint, /viewer scope/);
    assert.ok(!JSON.stringify(denied).includes("synthetic-invalid-grant"));
    delete data.sessions.primary.token;
    data.sessions.primary.sessionFile = renewal;
    data.sessions.primary.origin = f.baseUrl + "/private-host-path";
    await save();
    assert.equal((await check()).failures[0].path, "session.origin");
    data.sessions.primary.origin = f.baseUrl;
    for (const key of Object.keys(context)) {
      data.sessions.primary.context = { ...context, [key]: "different" };
      await save();
      const issue = (await run(2)).failures[0];
      assert.equal(issue.reason, "CONTEXT_MISMATCH");
      assert.equal(issue.path, "session.context." + key);
      assert.ok(!JSON.stringify(issue).includes("different"));
    }
    await block(2);
    data.sessions.primary.context = context;
    await save();
    await writeFile(
      checks,
      JSON.stringify({
        version: 1,
        cases: [{ ...spec, expected: "240.0000000000000001" }],
      }),
    );
    const failed = await run(1);
    assert.match(failed.summary, /order-amount.*dashboard.one.*rows.0.revenue/);
    const failure = failed.failures[0];
    assert.equal(failure.id, spec.id);
    assert.ok(
      failure.requestId && failure.expected && failure.actual && failure.hint,
    );
    assert.equal(failure.path, "rows.0.revenue");
    assert.equal((await check()).exitCode, 1);
    assert.ok(!JSON.stringify(failure).includes("240"));
    await writeFile(
      checks,
      JSON.stringify({
        version: 1,
        cases: [
          { ...spec, expected: "0" },
          { ...spec, id: "expired-view", session: "absent" },
          { ...spec, id: "valid" },
        ],
      }),
    );
    const mixed = await run(2);
    assert.equal(mixed.passed, 1);
    assert.deepEqual(
      mixed.failures.map((f) => f.exitCode),
      [1, 2],
    );
    assert.match(mixed.summary, /expired-view/);
    await rm(checks);
    await assert.rejects(
      f.cli(f.publisher.token, args, env),
      (e) => JSON.parse(e.stderr).error.code === "PROJECT_CHANGED",
    );
    await writeFile(checks, JSON.stringify({ version: 1, cases: [spec] }));
    // Change the source under the fixture while preserving the reviewed files.
    const { default: Database } = await import("better-sqlite3");
    const db = new Database(join(f.dir, "sales.db"));
    try {
      db.exec("UPDATE sales SET amount=121 WHERE id=1");
      await block(1);
      db.exec("UPDATE sales SET amount=120 WHERE id=1");
    } finally {
      db.close();
    }
    assert.equal(
      (await f.cli(f.publisher.token, args, env)).status,
      "published",
    );
  },
);
