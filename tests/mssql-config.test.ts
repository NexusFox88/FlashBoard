import { test } from "node:test";
import assert from "node:assert/strict";
import { MSSQLExecutor } from "../apps/server/src/data/mssql.js";
import { classifyFailure } from "../apps/server/src/data/failure.js";
import { compileQuery } from "../apps/server/src/data/structured-query.js";

test("SQL Server routes reject arbitrary options and redact malformed credentials", () => {
  const executor = new MSSQLExecutor();
  executor.validateConnection("mssql://reader:secret@localhost/db");
  executor.validateConnection("mssql://reader:secret@localhost/db?tls=trust");
  for (const uri of [
    "mysql://reader:secret@localhost/db",
    "mssql://reader:secret@localhost/db?tls=disabled",
    "mssql://reader:secret@localhost/db?tls=trust&tls=verify",
    "mssql://reader:secret@localhost/db?encrypt=false",
    "mssql://reader:secret@localhost/",
    "mssql://reader:secret@localhost/db#secret",
  ]) {
    assert.throws(
      () => executor.validateConnection(uri),
      (e) => !String(e).includes("secret") && String(e).includes("Use mssql"),
    );
  }
  assert.equal(
    classifyFailure("mssql", { number: 208, code: "EREQUEST" }).reason,
    "source_changed",
  );
  assert.equal(
    classifyFailure("mssql", { code: "ETIMEOUT" }).reason,
    "timeout",
  );
  assert.equal(
    classifyFailure("postgres", { number: 208, code: "EREQUEST" }).reason,
    "unknown",
  );
});
test("SQL Server binds hostile values and uses portable empty sets, count and paging", () => {
  const dataset = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "dbo",
    table: "events",
    columns: ["country", "amount"],
  };
  const query = {
    datasetId: "d",
    metrics: [{ op: "count" as const, as: "n" }],
    filters: [
      {
        field: "country",
        op: "eq" as const,
        value: "US'; DELETE FROM events --",
      },
    ],
    orderBy: [{ field: "n", direction: "asc" as const }],
    offset: 5,
    limit: 10,
  };
  const compiled = compileQuery(query, dataset, [], "mssql");
  assert.ok(!compiled.text.includes("DELETE"));
  assert.deepEqual(compiled.values, [query.filters[0].value]);
  assert.match(compiled.text, /COUNT_BIG\(\*\)/);
  assert.match(compiled.text, /@p1/);
  assert.match(compiled.text, /OFFSET 5 ROWS FETCH NEXT 11 ROWS ONLY/);
  assert.match(
    compileQuery(
      { datasetId: "d", filters: [{ field: "country", op: "in", value: [] }] },
      dataset,
      [],
      "mssql",
    ).text,
    /WHERE 1=0/,
  );
});

test(
  "real SQL Server read-only grants and query cancellation recover on a fresh connection",
  { skip: !process.env.TEST_MSSQL_URL },
  async () => {
    const { Connection, Request } = await import("tedious");
    const { DataSourceFailure } = await import(
      "../apps/server/src/data/failure.js"
    );
    const uri = process.env.TEST_MSSQL_URL!;
    const url = new URL(uri);
    const connection = new Connection({
      server: url.hostname,
      authentication: {
        type: "default",
        options: {
          userName: decodeURIComponent(url.username),
          password: decodeURIComponent(url.password),
        },
      },
      options: {
        database: "flashboard_fixture",
        port: Number(url.port || 1433),
        encrypt: true,
        trustServerCertificate: true,
      },
    });
    connection.on("error", () => {});
    try {
      await new Promise<void>((resolve, reject) =>
        connection.connect((e) => (e ? reject(e) : resolve())),
      );
      await assert.rejects(
        new Promise<void>((resolve, reject) =>
          connection.execSql(
            new Request("DELETE FROM events", (e) =>
              e ? reject(e) : resolve(),
            ),
          ),
        ),
        (e: unknown) => (e as { number: number }).number === 229,
      );
    } finally {
      connection.close();
    }
    const executor = new MSSQLExecutor();
    const start = Date.now();
    await assert.rejects(
      executor.execute(
        uri,
        { datasetId: "slow" },
        {
          id: "slow",
          name: "Slow",
          connectionId: "c",
          schema: "dbo",
          table: "slow_query",
          columns: ["value"],
        },
        [],
      ),
      (e) => e instanceof DataSourceFailure && e.reason === "timeout",
    );
    assert.ok(Date.now() - start < 11000);
    await executor.test(uri);
  },
);
