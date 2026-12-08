// Explicit opt-in: only a new, disposable loopback TiDB instance.
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
const uri = process.env.TEST_TIDB_ADMIN_URL;
if (!uri || process.env.TIDB_FIXTURE_SETUP !== "1")
  throw new Error("Explicit disposable TiDB fixture configuration required");
const url = new URL(uri);
if (
  url.protocol !== "tidb:" ||
  !["127.0.0.1", "localhost"].includes(url.hostname)
)
  throw new Error("Fixture setup requires a loopback TiDB service");
let connection;
for (let i = 0; i < 90; i++) {
  try {
    connection = await mysql.createConnection({
      host: url.hostname,
      port: Number(url.port || 4000),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      connectTimeout: 1000,
      multipleStatements: true,
    });
    break;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
if (!connection) throw new Error("Disposable TiDB did not become ready");
try {
  await connection.query(
    await readFile(new URL("./mysql-fixture.sql", import.meta.url), "utf8"),
  );
  await connection.query(`
    USE flashboard_fixture;
    CREATE TABLE exact_values (id BIGINT, amount DECIMAL(38,9));
    INSERT INTO exact_values VALUES (9007199254740993,12345678901234567890.123456789);
    CREATE SQL SECURITY INVOKER VIEW slow_query AS
      SELECT SUM(RAND()) AS value
      FROM events a CROSS JOIN events b CROSS JOIN events c CROSS JOIN events d
      CROSS JOIN events e CROSS JOIN events f CROSS JOIN events g CROSS JOIN events h
      CROSS JOIN events i CROSS JOIN events j CROSS JOIN events k CROSS JOIN events l
      CROSS JOIN events m CROSS JOIN events n;
  `);
} finally {
  await connection.end();
}
