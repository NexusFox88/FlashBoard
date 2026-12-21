// Run next to the disposable PostgreSQL fixture, never on the remote load client.
import { randomUUID } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { setInterval } from "node:timers/promises";
import pg from "pg";

const file = process.argv[2];
const connectionString = process.env.TEST_DATABASE_URL;
if (!file || !connectionString)
  throw new Error(
    "Use the isolated fixture_reader connection and a new observations file.",
  );
const client = new pg.Client({
  connectionString,
  connectionTimeoutMillis: 3000,
  statement_timeout: 3000,
});
const sql = await readFile(
  new URL("../docs/acceptance/g11-query-cost.sql", import.meta.url),
  "utf8",
);
const input = createInterface({ input: process.stdin, terminal: false });
let done = false;
input.once("line", () => {
  done = true;
});
input.once("close", () => {
  done = true;
});
let out,
  disconnected = false;
client.on("error", () => {
  disconnected = true;
});
try {
  await client.connect();
  out = await open(file, "wx", 0o600);
  const trialId = randomUUID();
  await out.writeFile(JSON.stringify({ trialId }) + "\n");
  const initial = performance.now();
  const snapshot = async () => {
    const {
      rows: [{ executions, execution_ms, returned_rows }],
    } = await client.query(sql);
    const {
      rows: [{ dealloc, stats_reset }],
    } = await client.query(
      "SELECT dealloc, stats_reset FROM pg_stat_statements_info",
    );
    const row = {
      elapsedMs: Math.round(performance.now() - initial),
      executions: Number(executions),
      executionMs: Number(execution_ms),
      rows: Number(returned_rows),
      dealloc: Number(dealloc),
      reset: stats_reset.toISOString(),
    };
    await out.writeFile(JSON.stringify(row) + "\n");
  };
  await snapshot();
  console.log(
    "Ready. Use trial ID " +
      trialId +
      " on the load client. Press Enter after the last response.",
  );
  for await (const _ of setInterval(250)) {
    if (disconnected) throw new Error();
    await snapshot();
    if (done) break;
  }
  console.log("Observation complete.");
} catch {
  console.error(
    "Observation unavailable. Check the disposable database, pg_stat_statements and output path.",
  );
  process.exitCode = 2;
} finally {
  input.close();
  await out?.close();
  await client.end();
}
