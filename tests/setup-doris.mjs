// Only explicitly selected disposable local services may receive fixture DDL.
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
const uri = process.env.TEST_DORIS_ADMIN_URL;
if (!uri || process.env.DORIS_FIXTURE_SETUP !== "1")
  throw new Error("Explicit disposable Doris fixture configuration required");
const url = new URL(uri);
if (
  url.protocol !== "doris:" ||
  !["127.0.0.1", "localhost"].includes(url.hostname)
)
  throw new Error("Fixture setup requires loopback Doris");
let connection;
let diagnostic = "not connected";
for (let i = 0; i < 120; i++) {
  try {
    connection = await mysql.createConnection({
      host: url.hostname,
      port: Number(url.port || 9030),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      connectTimeout: 1000,
    });
    const [nodes] = await connection.query("SHOW BACKENDS");
    diagnostic = JSON.stringify(
      nodes.map((node) => ({
        alive: node.Alive,
        decommissioned: node.SystemDecommissioned,
      })),
    );
    if (nodes.some((node) => String(node.Alive).toLowerCase() === "true"))
      break;
    await connection.end();
    connection = undefined;
  } catch (error) {
    diagnostic =
      typeof error.code === "string" ? error.code : "connection failed";
    if (connection) connection.destroy();
    connection = undefined;
  }
  await new Promise((done) => setTimeout(done, 1000));
}
if (!connection)
  throw new Error("Doris FE and BE did not become ready: " + diagnostic);
try {
  // Heartbeat Alive can precede the BE disk/tablet report. Probe actual storage
  // before loading fixtures, instead of relaxing the engine's capacity guards.
  await connection.query("CREATE DATABASE flashboard_fixture");
  let storageReady = false;
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      await connection.query(
        'CREATE TABLE IF NOT EXISTS flashboard_fixture.flashboard_readiness (id INT) DUPLICATE KEY(id) DISTRIBUTED BY HASH(id) BUCKETS 1 PROPERTIES("replication_num"="1")',
      );
      await connection.query(
        "SELECT COUNT(*) FROM flashboard_fixture.flashboard_readiness",
      );
      storageReady = true;
      break;
    } catch {
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
  if (!storageReady)
    throw new Error(
      "Doris storage did not become ready for table creation and reads",
    );
  await connection.query("DROP TABLE flashboard_fixture.flashboard_readiness");
  const statements = (
    await readFile(new URL("./doris-fixture.sql", import.meta.url), "utf8")
  )
    .split(";\n")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) await connection.query(statement);
} finally {
  await connection.end();
}
