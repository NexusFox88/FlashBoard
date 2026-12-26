// A disposable ledger and separate author, verifier, publisher and collector identities.
import assert from "node:assert/strict";
import { createClient } from "@flash_board/client";
import { fixture } from "./fixture.mjs";
import { verify } from "./verify.mjs";

const f = await fixture({ operationsRetention: 20000 });
try {
  const { token } = await f.admin.createServiceCredential({
    name: "Local collector",
    scopes: ["operations:read"],
    connectionIds: "*",
    expiresIn: 600,
  });
  async function page(cursor, credential = token) {
    const params = new URLSearchParams({ limit: "25" });
    if (cursor) {
      params.set("stream", cursor.stream);
      params.set("after", String(cursor.next));
    }
    const r = await fetch(f.baseUrl + "/api/operations?" + params, {
      headers: { Authorization: "Bearer " + credential },
      redirect: "error",
    });
    if (credential !== token) return assert.equal(r.status, 403);
    assert.equal(r.status, 200);
    return r.json();
  }
  await page(null, f.author.token);
  const first = await page();
  assert.equal(first.next, first.high);
  const publish = (d) =>
    f.publisher.api.publishDraft(d.id, { expectedVersion: d.version });
  const check = async (draft, amounts, passed) => {
    const result = await verify(f, draft);
    assert.equal(result.passed, passed);
    assert.equal(result.checks.length, 12);
    assert.deepEqual(result.amounts, {
      alpha: [1200, amounts[0]],
      beta: [460, amounts[1]],
    });
    console.log(
      "Draft USD",
      ...amounts,
      "·",
      result.failures.length,
      "failures across 12 comparisons",
    );
  };
  const read = async (tenant, expected) => {
    const session = await f.verifier.api.createEmbed(
      f.board.id,
      f.scope(tenant, f.policy.finance),
    );
    let id;
    const dashboard = createClient({
      token: session.token,
      baseUrl: f.baseUrl,
      fetch: async (url, init) => {
        const res = await fetch(url, {
          ...init,
          headers: { ...init.headers, Origin: f.baseUrl },
        });
        id = res.headers.get("x-request-id");
        return res;
      },
    });
    const total = await dashboard.queryChart(f.board.id, "total");
    assert.equal(total.rows[0].revenue, expected);
    assert.ok(id);
    return id;
  };
  const bad = await f.create("pending");
  await check(bad, [1120, 455], false);
  await assert.rejects(publish(bad), { code: "REVIEW_FAILED" });
  console.log("Blocked · REVIEW_FAILED");
  const draft = await f.create("net");
  await check(draft, [1130, 460], true);
  await f.set("suite", { ...f.suite, revision: 2 });
  await assert.rejects(publish(draft), { code: "REVIEW_SUITE_CHANGED" });
  await read("alpha", 1200);
  await read("beta", 460);
  console.log("Blocked · REVIEW_SUITE_CHANGED · live USD 1200 460");
  await check(draft, [1130, 460], true);
  const release = await publish(draft);
  const id = await read("alpha", 1130);
  await read("beta", 460);
  console.log("Published · USD 1130 460");
  const restored = await f.publisher.api.rollbackRelease(release.id, {
    expectedVersion: release.version,
  });
  assert.equal(restored.rollbackOf, release.id);
  await read("alpha", 1200);
  await read("beta", 460);
  console.log("Rolled back · USD 1200 460");

  const unacknowledged = await page(first);
  await f.restart();
  const replay = await page(first);
  assert.deepEqual(replay.events, unacknowledged.events);
  const retained = new Map();
  let cursor = replay;
  for (const e of [...unacknowledged.events, ...replay.events])
    retained.set(e.operationId, e);
  while (cursor.next < replay.high) {
    const next = await page(cursor);
    assert.ok(next.next > cursor.next);
    for (const e of next.events) retained.set(e.operationId, e);
    cursor = next;
  }
  assert.equal(retained.size, replay.high - first.next);
  const query = retained.get(id);
  assert.equal(query?.action, "query");
  assert.equal(query.result, "completed");
  const outcomes = [...retained.values()]
    .filter((e) => e.action === "publish" || e.action === "rollback")
    .map((e) => e.action + "." + e.result);
  assert.deepEqual(outcomes, [
    "publish.rejected",
    "publish.rejected",
    "publish.completed",
    "rollback.completed",
  ]);
  console.log(
    "After restart · matched X-Request-ID to query.completed · duplicate page removed",
  );
} finally {
  await f.dispose();
}
