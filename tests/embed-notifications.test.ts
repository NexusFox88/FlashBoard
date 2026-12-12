import test from "node:test";
import assert from "node:assert/strict";
import {
  readNotificationTarget,
  createEmbedNotifier,
} from "../apps/playground/src/embed-notifications.js";

test("renderer notifications require an exact HTTP parent and never send tokens or raw fields", () => {
  const channel = "01234567-89ab-cdef-0123-456789abcdef";
  for (const origin of [
    "null",
    "*",
    "javascript:alert(1)",
    "https://host.test/path",
    "https://user:pass@host.test",
    "https://host.test/",
  ]) {
    assert.equal(
      readNotificationTarget(
        new URLSearchParams({ parentOrigin: origin, channel }).toString(),
      ),
      undefined,
    );
  }
  assert.equal(readNotificationTarget("#token=secret"), undefined);
  const target = readNotificationTarget(
    new URLSearchParams({
      parentOrigin: "https://host.test",
      channel,
    }).toString(),
  );
  assert.deepEqual(target, { parentOrigin: "https://host.test", channel });
  const saved = Object.getOwnPropertyDescriptor(globalThis, "window");
  const sent: unknown[][] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { parent: { postMessage: (...args: unknown[]) => sent.push(args) } },
  });
  try {
    const notify = createEmbedNotifier(target, "d");
    notify({ dashboardId: "other", status: "loaded" });
    createEmbedNotifier(undefined, "d")({ dashboardId: "d", status: "loaded" });
    assert.equal(sent.length, 0);
    notify({
      dashboardId: "d",
      status: "error",
      httpStatus: 403,
      accessDenied: true,
    });
    notify({
      dashboardId: "d",
      chartId: "c",
      requestId: "query-1",
      serverRequestId: channel,
      status: "success",
    });
    assert.deepEqual(
      sent.map((args) => args[1]),
      ["https://host.test", "https://host.test"],
    );
    assert.deepEqual(sent[0][0], {
      protocol: "flashboard.embed",
      version: 1,
      channel,
      dashboardId: "d",
      sequence: 1,
      kind: "dashboard",
      status: "error",
    });
    assert.equal((sent[1][0] as { sequence: number }).sequence, 2);
    assert.equal(
      (sent[1][0] as { serverRequestId: string }).serverRequestId,
      channel,
    );
    notify({ kind: "calendar", dashboardId: "d", activeCount: 1 });
    assert.deepEqual(sent[2][0], {
      protocol: "flashboard.embed",
      version: 1,
      channel,
      dashboardId: "d",
      sequence: 3,
      kind: "calendar",
      status: "changed",
      activeCount: 1,
    });
    notify({ kind: "calendar", dashboardId: "d", activeCount: 99 });
    assert.equal(sent.length, 3);
  } finally {
    if (saved) Object.defineProperty(globalThis, "window", saved);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
