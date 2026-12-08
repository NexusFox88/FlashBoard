// Destructive fixture creation is restricted to an explicitly opted-in loopback service.
import { Connection, Request } from "tedious";
import { setTimeout as delay } from "node:timers/promises";
if (
  process.env.MSSQL_FIXTURE_SETUP !== "1" ||
  !process.env.TEST_MSSQL_ADMIN_URL
)
  throw new Error(
    "Explicit disposable SQL Server fixture configuration required",
  );
const url = new URL(process.env.TEST_MSSQL_ADMIN_URL);
if (
  url.protocol !== "mssql:" ||
  !["127.0.0.1", "localhost"].includes(url.hostname)
)
  throw new Error("Fixture setup requires loopback SQL Server");
let connection;
for (let i = 0; i < 90; i++) {
  const attempt = new Connection({
    server: url.hostname,
    authentication: {
      type: "default",
      options: {
        userName: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
      },
    },
    options: {
      port: Number(url.port || 1433),
      database: "master",
      encrypt: true,
      trustServerCertificate: true,
      connectTimeout: 2000,
      requestTimeout: 30000,
      maxRetriesOnTransientErrors: 0,
    },
  });
  attempt.on("error", () => {});
  try {
    await new Promise((resolve, reject) =>
      attempt.connect((e) => (e ? reject(e) : resolve())),
    );
    connection = attempt;
    break;
  } catch {
    attempt.close();
    await delay(2000);
  }
}
if (!connection) throw new Error("SQL Server fixture did not become ready");
const sql = (text) =>
  new Promise((resolve, reject) =>
    connection.execSqlBatch(
      new Request(text, (e) => (e ? reject(e) : resolve())),
    ),
  );
try {
  await sql("CREATE DATABASE flashboard_fixture");
  await sql(
    "CREATE LOGIN fixture_reader WITH PASSWORD = 'Mssql-Fixture-Only-2026!', CHECK_POLICY = OFF",
  );
  await sql(`USE flashboard_fixture;
    CREATE USER fixture_reader FOR LOGIN fixture_reader;
    GRANT SELECT TO fixture_reader;
    CREATE TABLE events (country nvarchar(32), amount decimal(18,2), occurred_at datetimeoffset, tenant nvarchar(32));
    INSERT INTO events VALUES ('US',1200,'2026-01-31T23:30:00+00:00','alpha'),('CN',1800,'2026-02-01T00:00:00+00:00','alpha'),('US',99000,'2026-02-01T00:00:00+00:00','beta'),('US',50,NULL,'alpha');
    CREATE TABLE exact_values (id bigint, amount decimal(38,9), [a.b] nvarchar(32), [quoted"field] nvarchar(32));
    INSERT INTO exact_values VALUES (9007199254740993,12345678901234567890.123456789,'dot','quoted');
  `);
  await sql("USE flashboard_fixture");
  await sql(
    "CREATE VIEW wide_single AS SELECT REPLICATE(CAST(CHAR(10) AS varchar(max)),9000000) AS payload",
  );
  await sql(
    "CREATE VIEW wide_many AS SELECT REPLICATE(CAST('x' AS varchar(max)),1000000) AS payload FROM events a CROSS JOIN events b CROSS JOIN events c",
  );
  await sql(
    "CREATE VIEW slow_query AS SELECT SUM(CAST(CHECKSUM(NEWID()) AS bigint)) AS value FROM " +
      Array.from({ length: 15 }, (_, i) => "events e" + i).join(" CROSS JOIN "),
  );
} finally {
  connection.close();
}
