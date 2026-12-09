import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSessionController,
  SessionRequestError,
} from "../packages/cli/templates/session.mjs";
function harness(issue) {
  let time = 0,
    next = 0;
  const timers = new Map();
  const statuses = [],
    sessions = [];
  const controller = createSessionController({
    issue,
    onSession: (s) => sessions.push(s),
    onStatus: (s) => statuses.push(s),
    now: () => time,
    schedule: (fn, delay) => {
      timers.set(++next, { fn, delay });
      return next;
    },
    cancel: (id) => timers.delete(id),
  });
  return { controller, timers, statuses, sessions, setTime: (v) => (time = v) };
}
const session = (expiry) => ({
  url: "https://charts.example/embed/id#token=opaque",
  expiresAt: new Date(expiry).toISOString(),
});
test("renewal schedules before expiry, deduplicates concurrent calls and refreshes on wake", async () => {
  let calls = 0;
  const h = harness(async () => {
    calls++;
    return session(calls * 900000);
  });
  await Promise.all([h.controller.refresh(), h.controller.refresh()]);
  assert.equal(calls, 1);
  assert.equal([...h.timers.values()][0].delay, 840000);
  h.setTime(850000);
  await h.controller.resume();
  assert.equal(calls, 2);
  assert.equal(h.sessions.length, 2);
  assert.equal(h.timers.size, 1);
  h.controller.stop();
  assert.equal(h.timers.size, 0);
  await h.controller.refresh();
  assert.equal(calls, 2);
});
test("renewal uses bounded backoff, redacts failure and manual retry recovers", async () => {
  let fail = true;
  const h = harness(async () => {
    if (fail) throw new Error("private-token");
    return session(10000);
  });
  for (const delay of [1000, 2000, 4000]) {
    await h.controller.refresh();
    assert.equal(h.statuses.at(-1).retryIn, delay);
  }
  await h.controller.refresh();
  assert.equal(h.statuses.at(-1).retryIn, null);
  assert.equal(h.timers.size, 0);
  assert.ok(!JSON.stringify(h.statuses).includes("private-token"));
  const stoppedStatuses = h.statuses.length;
  await h.controller.resume();
  assert.equal(h.statuses.length, stoppedStatuses);
  fail = false;
  await h.controller.retry();
  assert.equal(h.sessions.length, 1);
  assert.equal([...h.timers.values()][0].delay, 8000);
});
test("stop ignores an outstanding response and invalid sessions never reach iframe", async () => {
  let resolve;
  const h = harness(() => new Promise((r) => (resolve = r)));
  const pending = h.controller.refresh();
  await Promise.resolve();
  h.controller.stop();
  resolve(session(900000));
  await pending;
  assert.equal(h.sessions.length, 0);
  assert.equal(h.timers.size, 0);
  for (const bad of [
    session(0),
    { url: "javascript:alert(1)", expiresAt: new Date(90000).toISOString() },
    { url: "https://charts.example", expiresAt: "bad" },
  ]) {
    const h = harness(async () => bad);
    await h.controller.refresh();
    assert.equal(h.sessions.length, 0);
    assert.equal(h.statuses.at(-1).state, "error");
    h.controller.stop();
  }
});

test("HTTP authorization and input errors stop automatic retries while transient errors back off", async () => {
  for (const status of [400, 401, 403, 404, 409, 422]) {
    let fail = true;
    let calls = 0;
    const h = harness(async () => {
      calls++;
      if (fail) throw new SessionRequestError(status);
      return session(900000);
    });
    await h.controller.refresh();
    assert.equal(h.statuses.at(-1).retryIn, null);
    assert.equal(
      h.statuses.at(-1).clearSession,
      status === 401 || status === 403,
    );
    assert.equal(h.timers.size, 0);
    assert.equal(h.sessions.length, 0);
    await h.controller.resume();
    assert.equal(calls, 1);
    fail = false;
    await h.controller.retry();
    assert.equal(h.statuses.at(-1).state, "ready");
    assert.equal(h.sessions.length, 1);
    h.controller.stop();
  }
  for (const status of [408, 429, 500, 502, 503, 504]) {
    const h = harness(async () => {
      throw new SessionRequestError(status);
    });
    await h.controller.refresh();
    assert.equal(h.statuses.at(-1).retryIn, 1000);
    assert.equal(h.statuses.at(-1).clearSession, false);
    assert.equal(h.timers.size, 1);
    h.controller.stop();
  }
});
