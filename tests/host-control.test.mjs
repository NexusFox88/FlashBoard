import test from "node:test";
import assert from "node:assert/strict";
import { observeEmbed } from "../packages/cli/templates/embed-events.mjs";

const url = "https://charts.test/embed/orders#token=fixture";
function setup() {
  const target = Object.assign(new EventTarget(), {
    crypto: globalThis.crypto,
    location: { origin: "https://app.test" },
  });
  const sent = [],
    events = [];
  const frame = {
    src: "",
    removeAttribute() {
      this.src = "";
    },
    contentWindow: {
      postMessage: (data, origin) => sent.push({ data, origin }),
    },
  };
  const sdk = observeEmbed({ frame, target, onEvent: (e) => events.push(e) });
  sdk.navigate(url);
  const channel = new URLSearchParams(new URL(frame.src).hash.slice(1)).get(
    "channel",
  );
  const send = (payload = {}, overrides = {}) =>
    target.dispatchEvent(
      Object.assign(new Event("message"), {
        origin: "https://charts.test",
        source: frame.contentWindow,
        data: {
          protocol: "flashboard.embed",
          version: 2,
          dashboardId: "orders",
          kind: "ready",
          capabilities: ["refresh"],
          channel,
          ...payload,
        },
        ...overrides,
      }),
    );
  return { sdk, send, sent, frame, events, channel };
}
test("G02 old renderer keeps v1 notifications and returns a deterministic unsupported result", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { sdk, send, events } = setup();
  const denied = assert.rejects(sdk.ready(), { code: "UNSUPPORTED_PROTOCOL" });
  for (const patch of [
    { version: 3 },
    { dashboardId: "other" },
    { channel: "other" },
    { capabilities: ["unknown"] },
  ])
    send(patch);
  send({}, { origin: "https://other.test" });
  send({}, { source: {} });
  t.mock.timers.tick(5000);
  await denied;
  send({ version: 1, kind: "dashboard", sequence: 1, status: "loaded" });
  assert.equal(events.length, 1);
  sdk.destroy();
});
test("G02 ready, acknowledgements, timeouts, replacement, teardown", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { sdk, send, sent, frame, channel } = setup();
  let ready = 0;
  const off = sdk.on("ready", () => ready++);
  send();
  send();
  assert.equal(ready, 1);
  off();
  assert.deepEqual(await sdk.ready(), { capabilities: ["refresh"] });
  const done = sdk.refresh();
  const { data, origin } = sent[0];
  assert.equal(origin, "https://charts.test");
  assert.equal(data.channel, channel);
  assert.equal(data.command, "refresh");
  assert.ok(!JSON.stringify(sent).includes("fixture"));
  send({ kind: "ack", requestId: data.requestId, ok: true });
  await done;
  const timed = assert.rejects(sdk.refresh(), { code: "TIMEOUT" });
  send({ kind: "ack", requestId: data.requestId, ok: true });
  t.mock.timers.tick(5000);
  await timed;
  const pending = assert.rejects(sdk.refresh(), { code: "SESSION_REPLACED" });
  sdk.navigate(url);
  await pending;
  const waiting = assert.rejects(sdk.ready(), { code: "DESTROYED" });
  sdk.destroy();
  sdk.destroy();
  await waiting;
  await assert.rejects(sdk.refresh(), { code: "DESTROYED" });
  assert.equal(frame.src, "");
});

test("G02 a command queued before ready cannot move to a renewed channel", async () => {
  const { sdk, send, sent } = setup();
  const lost = assert.rejects(sdk.refresh(), { code: "SESSION_REPLACED" });
  send();
  sdk.navigate(url);
  await lost;
  assert.equal(sent.length, 0);
  sdk.destroy();
});

test("G04 host ignores malformed, ungranted, duplicate and retired action messages", () => {
  const { sdk, send } = setup();
  const actual = [];
  sdk.on("action", (event) => actual.push(event));
  const action = {
    kind: "action",
    name: "openOrder",
    sequence: 1,
    payload: { orderId: "1" },
  };
  send(action);
  send({ actions: ["openOrder"] });
  send({ ...action, payload: { orderId: "1", total: 500 } });
  send({ ...action, payload: { orderId: "/orders/6" } });
  send({ ...action, name: "openUrl" });
  send(action, { source: {} });
  send(action, { origin: "https://untrusted.test" });
  assert.deepEqual(actual, []);
  send(action);
  send(action);
  sdk.navigate(url);
  send({ ...action, sequence: 2 });
  assert.deepEqual(actual, [{ name: "openOrder", payload: { orderId: "1" } }]);
  sdk.destroy();
  const other = setup();
  other.sdk.on("action", () => assert.fail("missing action grant"));
  other.send();
  other.send(action);
  other.sdk.destroy();
});

test("G05 saved state is delivered once on the new channel, never in history or to another origin", async () => {
  const { sdk, send, frame, sent } = setup();
  const bookmark = {
    version: 1,
    dashboardId: "orders",
    fingerprint: "1".repeat(64),
    state: {
      version: 1,
      filters: { market: "private-value" },
      dates: {},
      drills: {},
    },
  };
  sdk.navigate(url, bookmark);
  const channel = new URLSearchParams(new URL(frame.src).hash.slice(1)).get(
    "channel",
  );
  assert.equal(frame.src.includes("private-value"), false);
  const request = { kind: "requestBookmark", channel };
  send({ kind: "requestBookmark" });
  send(request, { source: {} });
  send(request, { origin: "https://invalid.test" });
  assert.equal(sent.length, 0);
  send(request);
  send(request);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].origin, "https://charts.test");
  assert.deepEqual(sent[0].data.bookmark, bookmark);
  send({ kind: "bookmarkRejected", field: "bookmark.fingerprint", channel });
  await assert.rejects(sdk.ready(), {
    code: "BOOKMARK_INVALID",
    field: "bookmark.fingerprint",
  });
  sdk.destroy();
});
