import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connectParent } from "../apps/playground/src/embed-controls.js";
import type { Dashboard } from "@flash_board/schema";
test("G02 renderer requires server authority and only processes a command once", () => {
  const target = { channel: randomUUID(), parentOrigin: "https://app.test" };
  const replies: unknown[] = [];
  const parent = {
    postMessage: (data: unknown, origin: string) => {
      assert.equal(origin, target.parentOrigin);
      replies.push(data);
    },
  };
  const events = new EventTarget();
  const connect = connectParent(
    target,
    Object.assign(events, { parent }) as unknown as Window,
  );
  const dashboard = { id: "orders" } as Dashboard;
  let refreshes = 0;
  const api = {
    onAction: () => () => {},
    getState: () => ({
      version: 1 as const,
      filters: {},
      dates: {},
      drills: {},
    }),
    subscribe: () => () => {},
    setState: () => {},
    reset: () => {},
    refresh: () => {
      refreshes++;
    },
  };
  for (const controlOrigin of [undefined, "https://other.test"])
    connect({ ...dashboard, controlOrigin }, api);
  assert.deepEqual(replies, []);
  const stop = connect(
    { ...dashboard, controlOrigin: target.parentOrigin },
    api,
  );
  assert.equal(replies.length, 1);
  const message = {
    protocol: "flashboard.embed",
    version: 2,
    kind: "command",
    channel: target.channel,
    dashboardId: dashboard.id,
    requestId: randomUUID(),
    command: "refresh",
  };
  const send = (
    data: unknown,
    origin = target.parentOrigin,
    source: object = parent,
  ) =>
    events.dispatchEvent(
      Object.assign(new Event("message"), { origin, source, data }),
    );
  send(message, "https://other.test");
  send(message, target.parentOrigin, {});
  for (const patch of [
    { version: 1 },
    { channel: randomUUID() },
    { dashboardId: "other" },
    { command: "unknown" },
    { payload: { token: "extra" } },
    { requestId: "malformed" },
  ])
    send({ ...message, ...patch });
  assert.equal(replies.length, 1);
  assert.equal(refreshes, 0);
  send(message);
  send(message);
  assert.equal(refreshes, 1);
  assert.equal(replies.length, 2);
  stop?.();
  send({ ...message, requestId: randomUUID() });
  assert.equal(refreshes, 1);
});
