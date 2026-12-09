import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
const root = dirname(require.resolve("mysql2/package.json"));
const Packet = require(join(root, "lib/packets/packet.js"));
const Header = require(join(root, "lib/packets/prepared_statement_header.js"));
function packet(length, warnings = 0) {
  const buffer = Buffer.alloc(length + 4);
  buffer.writeUInt32LE(123, 5);
  buffer.writeUInt16LE(2, 9);
  buffer.writeUInt16LE(3, 11);
  if (length >= 12) buffer.writeUInt16LE(warnings, 14);
  return new Packet(1, buffer, 0, buffer.length);
}
test("pinned mysql2 parses legal short and full prepare headers while rejecting partial warning fields", () => {
  assert.deepEqual(
    { ...new Header(packet(10)) },
    { id: 123, fieldCount: 2, parameterCount: 3, warningCount: 0 },
  );
  assert.deepEqual(
    { ...new Header(packet(12, 42)) },
    { id: 123, fieldCount: 2, parameterCount: 3, warningCount: 42 },
  );
  assert.throws(() => new Header(packet(11)), RangeError);
  execFileSync(process.execPath, ["scripts/patch-mysql2.mjs"]);
  execFileSync(process.execPath, ["scripts/patch-mysql2.mjs"]);
  assert.equal(new Header(packet(10)).warningCount, 0);
});
