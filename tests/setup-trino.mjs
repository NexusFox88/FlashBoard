// Synthetic fixture only. Refuses implicit provisioning or a non-fixture catalog.
import { readFile } from "node:fs/promises";
import { runTrinoStatement } from "../apps/server/dist/data/trino.js";
const uri = process.env.TEST_TRINO_ADMIN_URL;
if (
  process.env.TRINO_FIXTURE_SETUP !== "1" ||
  !uri ||
  new URL(uri).pathname !== "/flashboard_fixture" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(new URL(uri).hostname)
)
  throw new Error("Explicit isolated Trino fixture required");
const sql = await readFile(
  new URL("./trino-fixture.sql", import.meta.url),
  "utf8",
);
for (const statement of sql
  .split(";")
  .map((s) => s.trim())
  .filter(Boolean))
  await runTrinoStatement(uri, statement);
console.log("Synthetic Trino fixture initialized");
