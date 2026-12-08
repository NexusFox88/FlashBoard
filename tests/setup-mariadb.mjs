// Only for a disposable loopback fixture, never an application database.
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
const uri = process.env.TEST_MARIADB_ADMIN_URL;
if (!uri || process.env.MARIADB_FIXTURE_SETUP !== "1")
  throw new Error("Explicit disposable MariaDB fixture configuration required");
const url = new URL(uri);
if (
  url.protocol !== "mariadb:" ||
  !["127.0.0.1", "localhost"].includes(url.hostname)
)
  throw new Error("Fixture setup requires a loopback MariaDB service");
const connection = await mysql.createConnection({
  host: url.hostname,
  port: Number(url.port || 3306),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  multipleStatements: true,
});
try {
  await connection.query(
    await readFile(new URL("./mysql-fixture.sql", import.meta.url), "utf8"),
  );
  await connection.query(`
    USE flashboard_fixture;
    CREATE TABLE exact_values (id BIGINT, amount DECIMAL(38,9));
    INSERT INTO exact_values VALUES (9007199254740993,12345678901234567890.123456789);
    CREATE SQL SECURITY INVOKER VIEW slow_query AS SELECT BENCHMARK(1000000000, SHA2('fixture',256)) AS value;
  `);
} finally {
  await connection.end();
}
