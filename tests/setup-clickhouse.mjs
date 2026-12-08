// Run only against a new disposable service; never an application database.
import { createClient, ClickHouseLogLevel } from "@clickhouse/client";
import { readFile } from "node:fs/promises";
const uri = process.env.TEST_CLICKHOUSE_ADMIN_URL;
if (!uri || process.env.CLICKHOUSE_FIXTURE_SETUP !== "1")
  throw new Error(
    "Explicit disposable ClickHouse fixture configuration required",
  );
if (!["127.0.0.1", "localhost"].includes(new URL(uri).hostname))
  throw new Error("Fixture setup requires a loopback service");
const client = createClient({
  url: uri,
  log: { level: ClickHouseLogLevel.OFF },
});
try {
  const sql = await readFile(
    new URL("./clickhouse-fixture.sql", import.meta.url),
    "utf8",
  );
  for (const query of sql
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await client.command({ query });
} finally {
  await client.close();
}
