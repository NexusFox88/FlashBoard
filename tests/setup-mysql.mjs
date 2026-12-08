// Only for an isolated disposable CI service. Never run against an application database.
import mysql from "mysql2/promise";
import { readFile, mkdir, writeFile } from "node:fs/promises";
const uri = process.env.TEST_MYSQL_ADMIN_URL;
if (!uri || process.env.MYSQL_FIXTURE_SETUP !== "1")
  throw new Error("Explicit disposable MySQL fixture configuration required");
const url = new URL(uri);
if (!["127.0.0.1", "localhost"].includes(url.hostname))
  throw new Error("Fixture setup requires a loopback service");
const connection = await mysql.createConnection({
  host: url.hostname,
  port: Number(url.port || 3306),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  ssl: { rejectUnauthorized: false, verifyIdentity: false },
  multipleStatements: true,
});
try {
  await connection.query(
    await readFile(new URL("./mysql-fixture.sql", import.meta.url), "utf8"),
  );
  const [rows] = await connection.query(
    "SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key'",
  );
  if (!rows[0]?.Value?.startsWith("-----BEGIN PUBLIC KEY-----"))
    throw new Error("Fixture server did not provide its public key");
  await mkdir(".test-runtime", { recursive: true, mode: 0o700 });
  await writeFile(".test-runtime/mysql-public-key.pem", rows[0].Value, {
    mode: 0o600,
  });
} finally {
  await connection.end();
}
