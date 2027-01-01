import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { demo } from "./server.mjs";
import { fixture, reference } from "./fixture.mjs";
import { rankingReport } from "./ranking.mjs";
import { connectRanking } from "./bearer.mjs";

let db, server, base;
const forum = [{ field: "platform", op: "eq", value: "Forum" }];
const input = (filters = []) => ({ chartId: "top_users", filters });
const post = (token, data, path = "/report") =>
  fetch(base + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
  });
async function session() {
  const response = await fetch(base + "/session");
  return response.headers.get("set-cookie").split(";")[0].split("=")[1];
}
before(async () => {
  db = await fixture();
  server = demo(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  server?.close();
  await db?.close();
});

test("all four rankings match independent native sums, including nulls and ties", async () => {
  const token = await session();
  for (const p of [null, "Forum", "Video", "Social"]) {
    const response = await post(
      token,
      input(p ? [{ ...forum[0], value: p }] : []),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const { rows } = (await response.json()).charts[0].data;
    const native = await reference(db, "studio", p);
    assert.equal(rows.length, 10);
    assert.deepEqual(
      rows.map(({ user_id, total_engagement }) => ({
        user_id,
        total_engagement,
      })),
      native.top_users,
    );
    for (const r of rows) {
      assert.equal(
        r.total_engagement,
        r.total_likes + r.total_shares + r.total_comments + r.total_views,
      );
      assert.ok(r.user_id && r.user_id !== "Outside" && !("workspace" in r));
    }
    if (!p) assert.ok(!rows.some((r) => r.user_id === "Mina"));
    if (p === "Forum") {
      assert.deepEqual(
        rows.slice(0, 3).map((r) => [r.user_id, r.total_engagement]),
        [
          ["Mina", 360],
          ["Fay", 110],
          ["Noa", 110],
        ],
      );
    }
  }
});
test("reject missing login, unknown fields, spoofed scope and extra filters", async () => {
  assert.equal((await post(null, input())).status, 401);
  const token = await session();
  for (const data of [
    { ...input(), workspace: "other" },
    input([{ ...forum[0], field: "workspace" }]),
    input([{ ...forum[0], value: "Other" }]),
    input([...forum, ...forum]),
    input([{ ...forum[0], op: "gte" }]),
    { ...input(), chartId: "other" },
  ])
    assert.equal((await post(token, data)).status, 400);
});
test("bearer host keeps its fetch helper and loses access independently", async () => {
  const token = await session(),
    other = await session();
  let rows, denied;
  const api = async (path, init) => {
    const res = await fetch(base + path, {
      ...init,
      headers: { ...init.headers, Authorization: "Bearer " + token },
    });
    if (!res.ok)
      throw Object.assign(new Error("request failed"), { status: res.status });
    return res.json();
  };
  const view = connectRanking(
    api,
    (r) => (rows = r),
    (e) => (denied = e),
  );
  await view.select("Forum");
  assert.equal(rows[0].user_id, "Mina");
  await post(token, { allowed: false }, "/session");
  await view.select("Social");
  assert.equal(denied.status, 403);
  assert.deepEqual(rows, []);
  for (const path of ["top-users", "engagement-stats", "reward-stats"]) {
    assert.equal(
      (
        await fetch(base + "/admin/" + path, {
          headers: { Authorization: "Bearer " + token },
        })
      ).status,
      403,
    );
  }
  assert.equal((await post(other, input(forum))).status, 200);
});
test("an older bearer result cannot refill a cleared view after denial", async () => {
  const old = Promise.withResolvers();
  let displayed, error;
  const view = connectRanking(
    (_, init) =>
      JSON.parse(init.body).filters.length ? old.promise : Promise.reject(401),
    (r) => (displayed = r),
    (e) => (error = e),
  );
  const pending = view.select("Forum");
  await view.select(null);
  old.resolve({ charts: [{ data: { rows: [{ user_id: "Mina" }] } }] });
  await pending;
  assert.deepEqual(displayed, []);
  assert.equal(error, 401);
});
test("SDK rejects revoked access, changed identity and foreign rows before returning data", async () => {
  const request = { drill: { chartId: "top_users", index: 0 }, filters: forum };
  const auth = { viewerId: "one", workspace: "studio" };
  for (const next of [
    null,
    { ...auth, viewerId: "two" },
    { ...auth, workspace: "other" },
  ]) {
    let current = auth;
    const dbWithRevocation = {
      query: async (...args) => {
        const data = await db.query(...args);
        current = next;
        return data;
      },
    };
    await assert.rejects(
      rankingReport(dbWithRevocation, () => current).run({}, request),
      { status: 403 },
    );
  }
  const mixed = {
    query: () => ({ rows: [{ workspace: "other", user_id: "Outside" }] }),
  };
  await assert.rejects(rankingReport(mixed, () => auth).run({}, request), {
    status: 403,
  });
});
