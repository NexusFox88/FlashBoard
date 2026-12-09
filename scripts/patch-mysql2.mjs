// mysql2 is MIT-licensed; its installed LICENSE remains unchanged.
// Protocol: warning_count is absent in a legal 10-byte COM_STMT_PREPARE_OK.
// Pinned source hash prevents silently applying this patch to a different driver.
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
const require = createRequire(import.meta.url);
const root = dirname(require.resolve("mysql2/package.json"));
const { version } = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
);
const target = join(root, "lib/packets/prepared_statement_header.js");
const originalLine = "this.warningCount = packet.readInt16();";
const patchedLine =
  "this.warningCount = packet.offset === packet.end ? 0 : packet.readInt16();";
const expectedHash =
  "871f2b27e7bc56bbf887640b08398fd3b1efb8f9f8b18f39b059affb7ea33a36";
const source = await readFile(target, "utf8");
const original = source.replace(patchedLine, originalLine);
if (
  version !== "3.26.1" ||
  createHash("sha256").update(original).digest("hex") !== expectedHash
)
  throw new Error(
    "mysql2 source changed; review the prepared-header compatibility patch before installing",
  );
if (source === original)
  await writeFile(target, source.replace(originalLine, patchedLine));
