// Only explicitly selected disposable local services may receive fixture DDL.
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
const uri = process.env.TEST_STARROCKS_ADMIN_URL;
if (!uri || process.env.STARROCKS_FIXTURE_SETUP !== "1")
  throw new Error(
    "Explicit disposable StarRocks fixture configuration required",
  );
const url = new URL(uri);
if (
  url.protocol !== "starrocks:" ||
  !["127.0.0.1", "localhost"].includes(url.hostname)
)
  throw new Error("Fixture setup requires loopback StarRocks");
let connection;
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
    if (nodes.some((node) => String(node.Alive).toLowerCase() === "true"))
      break;
    await connection.end();
    connection = undefined;
  } catch {
    if (connection) connection.destroy();
    connection = undefined;
  }
  await new Promise((done) => setTimeout(done, 1000));
}
if (!connection) throw new Error("StarRocks FE and BE did not become ready");
try {
  const statements = (
    await readFile(new URL("./starrocks-fixture.sql", import.meta.url), "utf8")
  )
    .split(";\n")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) await connection.query(statement);
} finally {
  await connection.end();
}
