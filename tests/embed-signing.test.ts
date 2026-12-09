import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  embedSignature,
  verifyEmbedSignature,
  parsePreviousTokenSecrets,
} from "../apps/server/src/embed-signing.js";
const active = "new-key-".repeat(8),
  old = "old-key-".repeat(8),
  other = "other-key-".repeat(8);
test("signatures remain wire-compatible and previous keys expire at their fixed deadline", () => {
  const payload = Buffer.from('{"v":1,"dashboardId":"d"}').toString(
    "base64url",
  );
  const previous = parsePreviousTokenSecrets(
    [
      { secret: old, expiresAt: 110 },
      { secret: other, expiresAt: 105 },
    ],
    active,
    100,
  );
  const oldSignature = createHmac("sha256", old)
    .update(payload)
    .digest("base64url");
  assert.equal(embedSignature(payload, old), oldSignature);
  assert.equal(
    verifyEmbedSignature(payload, oldSignature, active, previous, 109.99),
    true,
  );
  assert.equal(
    verifyEmbedSignature(payload, oldSignature, active, previous, 110),
    false,
  );
  assert.equal(
    verifyEmbedSignature(
      payload,
      embedSignature(payload, other),
      active,
      previous,
      105,
    ),
    false,
  );
  assert.equal(
    verifyEmbedSignature(
      payload,
      embedSignature(payload, active),
      active,
      previous,
      100000,
    ),
    true,
  );
  assert.equal(
    verifyEmbedSignature(payload + "x", oldSignature, active, previous, 100),
    false,
  );
  assert.equal(
    verifyEmbedSignature(payload, oldSignature, active, [], 100),
    false,
  );
  for (const signature of [
    "",
    oldSignature + "=",
    "!".repeat(43),
    "x".repeat(43),
  ])
    assert.equal(
      verifyEmbedSignature(payload, signature, active, previous, 100),
      false,
    );
});
test("rotation configuration is bounded, immutable and redacted on failure", () => {
  const input = [{ secret: old, expiresAt: 110 }];
  const parsed = parsePreviousTokenSecrets(input, active, 100);
  input[0].expiresAt = 1000;
  input[0].secret = other;
  assert.equal(parsed[0].expiresAt, 110);
  assert.equal(parsed[0].secret, old);
  assert.ok(Object.isFrozen(parsed) && Object.isFrozen(parsed[0]));
  assert.deepEqual(parsePreviousTokenSecrets("[]", active, 100), []);
  assert.equal(
    parsePreviousTokenSecrets([{ secret: old, expiresAt: 1 }], active, 100)[0]
      .expiresAt,
    1,
  );
  for (const value of [
    null,
    {},
    "broken-private-input",
    [{ secret: old, expiresAt: 3701 }],
    [{ secret: old, expiresAt: 0 }],
    [{ secret: old, expiresAt: 100.1 }],
    [{ secret: old, expiresAt: "110" }],
    [{ secret: old, expiresAt: 110, unexpected: true }],
    [{ secret: active, expiresAt: 110 }],
    [
      { secret: old, expiresAt: 110 },
      { secret: old, expiresAt: 120 },
    ],
    Array(3).fill({ secret: old, expiresAt: 110 }),
    [{ secret: "short-private-input", expiresAt: 110 }],
  ]) {
    assert.throws(
      () => parsePreviousTokenSecrets(value, active, 100),
      (error) =>
        String(error).includes("PREVIOUS_TOKEN_SECRETS") &&
        !String(error).includes(old) &&
        !String(error).includes("private-input"),
    );
  }
  assert.throws(() =>
    parsePreviousTokenSecrets(
      [
        { secret: "a".repeat(32) + "\ud800", expiresAt: 110 },
        { secret: "a".repeat(32) + "\ud801", expiresAt: 110 },
      ],
      active,
      100,
    ),
  );
});
