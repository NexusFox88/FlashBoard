import test from "node:test";
import assert from "node:assert/strict";
import { observeEmbed } from "../packages/cli/templates/embed-events.mjs";

test("calendar notifications remain bounded and strip selection values", () => {
  const target = new EventTarget();
  target.location = { origin: "https://host.test" };
  target.crypto = globalThis.crypto;
  const frame = { contentWindow: {}, src: "" };
  const events = [];
  const observer = observeEmbed({
    frame,
    target,
    onEvent: (e) => events.push(e),
  });
  observer.navigate("https://renderer.test/embed/d#token=private-test-token");
  const channel = new URLSearchParams(new URL(frame.src).hash.slice(1)).get(
    "channel",
  );
  const send = (activeCount, sequence = 1) => {
    const event = new Event("message");
    Object.assign(event, {
      source: frame.contentWindow,
      origin: "https://renderer.test",
      data: {
        protocol: "flashboard.embed",
        version: 1,
        channel,
        dashboardId: "d",
        kind: "calendar",
        status: "changed",
        sequence,
        activeCount,
        dateFilters: { private: "not forwarded" },
      },
    });
    target.dispatchEvent(event);
  };
  for (const value of [-1, 6, 1.5, "1", {}]) send(value);
  assert.equal(events.length, 0);
  send(1);
  send(0, 2);
  assert.deepEqual(events, [
    { kind: "calendar", status: "changed", dashboardId: "d", activeCount: 1 },
    { kind: "calendar", status: "changed", dashboardId: "d", activeCount: 0 },
  ]);
  observer.stop();
});

test("iframe observer pins source, origin, version, channel and sequence and clears access", () => {
  const target = new EventTarget();
  target.location = { origin: "https://host.test" };
  target.crypto = globalThis.crypto;
  const frame = {
    contentWindow: {},
    src: "",
    removeAttribute() {
      this.src = "";
    },
  };
  const received = [];
  const observer = observeEmbed({
    frame,
    target,
    onEvent: (e) => received.push(e),
  });
  observer.navigate(
    "https://renderer.test/embed/dashboard#token=fixture-secret",
  );
  const first = new URLSearchParams(new URL(frame.src).hash.slice(1));
  assert.equal(first.get("parentOrigin"), target.location.origin);
  assert.equal(first.get("token"), "fixture-secret");
  const base = {
    protocol: "flashboard.embed",
    version: 1,
    channel: first.get("channel"),
    dashboardId: "dashboard",
    sequence: 1,
    kind: "dashboard",
    status: "loaded",
  };
  function send(
    data = base,
    origin = "https://renderer.test",
    source = frame.contentWindow,
  ) {
    const event = new Event("message");
    Object.assign(event, { data, origin, source });
    target.dispatchEvent(event);
  }
  send(base, "https://other.test");
  send(base, "https://renderer.test", {});
  send({ ...base, version: 2 });
  send({ ...base, channel: "wrong" });
  send({ ...base, dashboardId: "other" });
  send({ ...base, sequence: NaN });
  send({ ...base, status: "unknown" });
  assert.equal(received.length, 0);
  send({ ...base, token: "must-not-forward" });
  send();
  assert.deepEqual(received, [
    { kind: "dashboard", status: "loaded", dashboardId: "dashboard" },
  ]);
  const chart = {
    ...base,
    sequence: 2,
    kind: "chart",
    status: "success",
    chartId: "c",
    requestId: crypto.randomUUID(),
    serverRequestId: crypto.randomUUID(),
    rows: [{ private: true }],
  };
  send(chart);
  assert.deepEqual(received[1], {
    kind: "chart",
    status: "success",
    dashboardId: "dashboard",
    chartId: "c",
    requestId: chart.requestId,
    serverRequestId: chart.serverRequestId,
  });
  observer.navigate(
    "https://renderer.test/embed/dashboard#token=renewed-secret",
  );
  send({ ...chart, sequence: 3 });
  assert.equal(received.length, 2, "previous session channel is ignored");
  const channel = new URLSearchParams(new URL(frame.src).hash.slice(1)).get(
    "channel",
  );
  send({ ...base, channel });
  assert.equal(received.length, 3);
  observer.clear();
  send({ ...chart, channel, sequence: 4 });
  assert.equal(frame.src, "");
  assert.equal(received.length, 3);
  assert.throws(() => observer.navigate("javascript:alert(1)"));
  observer.stop();
  assert.throws(() =>
    observer.navigate("https://renderer.test/embed/dashboard#token=x"),
  );
});
