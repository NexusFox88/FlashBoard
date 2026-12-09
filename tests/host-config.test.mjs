import { test } from "node:test";
import assert from "node:assert/strict";
import { readHostConfig } from "../packages/cli/templates/config.mjs";
const valid = {
  FLASHBOARD_URL: "https://api.example.com/",
  FLASHBOARD_IFRAME_ORIGIN: "https://charts.example.com",
  FLASHBOARD_ADMIN_TOKEN: "a".repeat(32),
  FLASHBOARD_DASHBOARD_ID: "saved-dashboard",
  FLASHBOARD_ROW_FILTERS: '[{"field":"tenant_id","op":"eq","value":"alpha"}]',
  HOST_ORIGIN: "http://127.0.0.1:4175",
};
test("host configuration preserves separate API, renderer and host origins and explicit policies", () => {
  const config = readHostConfig(valid);
  assert.equal(config.api.origin, "https://api.example.com");
  assert.equal(config.iframeOrigin, "https://charts.example.com");
  assert.equal(config.hostOrigin.origin, valid.HOST_ORIGIN);
  assert.equal(config.port, 4175);
  assert.equal(config.sessionTtl, 900);
  assert.equal(config.rowFilters[0].value, "alpha");
  assert.deepEqual(
    readHostConfig({ ...valid, FLASHBOARD_ROW_FILTERS: "[]" }).rowFilters,
    [],
  );
});
test("host configuration rejects invalid values without disclosing supplied credentials or policy", () => {
  for (const field of [
    "FLASHBOARD_URL",
    "FLASHBOARD_IFRAME_ORIGIN",
    "HOST_ORIGIN",
  ]) {
    for (const value of [
      "not-a-url-secret",
      "https://user:secret@example.com",
      "file:///secret",
      "https://example.com/path",
      "https://example.com?secret=private",
      "https://example.com/#private",
      " https://example.com",
      "https://example.com\\private",
    ]) {
      assert.throws(() => readHostConfig({ ...valid, [field]: value }), {
        message: `Invalid ${field}; check the starter configuration guide`,
      });
    }
  }
  for (const [field, values] of Object.entries({
    FLASHBOARD_ADMIN_TOKEN: ["short-private-secret", "a".repeat(32) + "\n"],
    FLASHBOARD_ROW_FILTERS: [
      "private-invalid-json",
      '{"secret":"private"}',
      "null",
      "",
    ],
    PORT: ["0", "-1", "65536", "3e3", "", "private-port"],
    SESSION_TTL_SECONDS: ["9", "3601", "1e3", "", "private-ttl"],
  })) {
    for (const value of values)
      assert.throws(() => readHostConfig({ ...valid, [field]: value }), {
        message: `Invalid ${field}; check the starter configuration guide`,
      });
  }
});
