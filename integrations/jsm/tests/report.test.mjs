import { test } from "node:test";
import assert from "node:assert/strict";
import { outcome, sync } from "../operator.mjs";
import { report } from "../src/report.mjs";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const cloud = "a0000000-1111-4111-8222-000000000001";
const config = {
  desk: "5",
  sla: "13",
  board: "test",
  cloud,
  origin: "https://bi.example.org",
};
const context = {
  installContext: "ari:cloud:jira::site/" + cloud,
  accountId: "portal-a",
};
const cycle = (time, breached) => ({
  stopTime: { epochMillis: time },
  breached,
});
test("active beats history, otherwise the latest completed clock wins", () => {
  const completedCycles = [cycle(4, true), cycle(1, false)];
  assert.equal(outcome({ completedCycles }), "missed");
  for (const [breached, paused, status] of [
    [true, true, "overdue"],
    [false, true, "paused"],
    [false, false, "running"],
  ]) {
    assert.equal(
      outcome({ completedCycles, ongoingCycle: { breached, paused } }),
      status,
    );
  }
  assert.equal(outcome(null), "unmeasured");
  assert.throws(() => outcome({ completedCycles: [{}] }));
  assert.throws(() => outcome({ ongoingCycle: {} }));
});
test("deny anonymous callers, wrong installations and incomplete permissions before issuance", async () => {
  let calls = 0;
  const empty = async () => {
    calls++;
    return { values: [], start: 0, isLastPage: true };
  };
  for (const change of [
    { accountId: "" },
    { accountId: "unidentified" },
    { accountType: "anonymous" },
    { cloudId: "other" },
    { installContext: "other" },
  ]) {
    await assert.rejects(() =>
      report({ context: { ...context, ...change }, page: empty, config }),
    );
  }
  assert.equal(calls, 0);
  const blank = await report({ context, config, page: empty });
  assert.deepEqual(blank.rows, []);
  assert.equal(calls, 1);
  for (const values of [
    [],
    [
      {
        serviceDeskId: "9",
        issueId: "12",
        issueKey: "OTHER-1",
        createdDate: { epochMillis: 1 },
      },
    ],
  ]) {
    await assert.rejects(() =>
      report({
        context,
        config,
        page: async () => ({ start: 0, isLastPage: false, values }),
      }),
    );
  }
});
test("a bounded allowlist, no payload expansion, every response row must be in scope", async () => {
  const page = async (_, start, limit) => ({
    values: Array.from({ length: limit }, (_, i) => ({
      issueId: String(start + i + 1),
      issueKey: "T-" + (i + 1),
      serviceDeskId: "5",
      createdDate: { epochMillis: 123 },
    })),
    start,
    isLastPage: false,
  });
  const opts = {
    page,
    config,
    context,
    payload: { issue: 321 },
    token: "issuer",
    fetcher: async (url, init) => {
      if (url.endsWith("/embed")) {
        const { rowFilters } = JSON.parse(init.body);
        assert.equal(
          rowFilters.find((f) => f.field === "issue").value.length,
          100,
        );
        return Response.json({ token: "viewer" });
      }
      return Response.json({ rows: [] });
    },
  };
  const view = await report(opts);
  assert.equal(view.limited, true);
  assert.equal(view.rows.length, 100);
  assert.ok(view.rows.every((r) => r.outcome === "unavailable"));
  await assert.rejects(() =>
    report({
      ...opts,
      fetcher: async () =>
        Response.json({
          token: "v",
          rows: [
            { issue: "321", snapshot: Date.now(), outcome: "met", tickets: 1 },
          ],
        }),
    }),
  );
});
test("sync failure preserves the prior snapshot", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jsm-"));
  const env = {
    JIRA_SITE: "https://example.atlassian.net",
    JIRA_EMAIL: "agent",
    JIRA_API_TOKEN: "fixture",
    JSM_DESK_ID: "5",
    JSM_PUBLIC_SLA_ID: "13",
    SNAPSHOT_PATH: join(dir, "test.sqlite"),
  };
  let denied = false;
  try {
    const api = async (url) => {
      if (url.endsWith("tenant_info")) return Response.json({ cloudId: cloud });
      if (url.endsWith("servicedesk/5"))
        return Response.json({ id: "5", projectId: "21" });
      if (url.endsWith("/jql"))
        return Response.json({
          issues: [{ id: "1", fields: { project: { id: "21" } } }],
          isLast: true,
        });
      if (denied) return new Response(null, { status: 429 });
      return Response.json({
        start: 0,
        isLastPage: true,
        values: [
          { id: "13", name: "Resolution", completedCycles: [cycle(1, false)] },
        ],
      });
    };
    await sync(env, api);
    const before = readFileSync(env.SNAPSHOT_PATH);
    denied = true;
    await assert.rejects(() => sync(env, api), /429/);
    assert.deepEqual(readFileSync(env.SNAPSHOT_PATH), before);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
