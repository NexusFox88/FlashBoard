import {
  extractedSql,
  sqlTestRuntime,
  fileSourceUri,
} from "./sql-test-runtime.js";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { spawn } from "node:child_process";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import { sqlDefinitionSchema } from "@flash_board/schema";
import {
  compileSqlDefinition,
  bindSqlTemplate,
} from "../apps/server/src/data/sql-authoring.js";
import type { BuiltinSqlDialect } from "../apps/server/src/data/dialects.js";

const python = process.env.SQL_PYTHON;
const skip =
  !python && "Set SQL_PYTHON to the pinned SQLGlot Python environment";
const denied = (code: string) => (error: unknown) =>
  error instanceof ApiError && error.code === code;
const definition = sqlDefinitionSchema.parse({
  text: `WITH scoped AS (
    SELECT o.id, o.amount, c.industry FROM orders o JOIN customers c
      ON o.customer_id=c.id AND o.tenant=c.tenant WHERE o.tenant=:tenant
  ) SELECT id, industry, amount, SUM(amount) OVER () AS total
    FROM scoped WHERE amount >= :minimum ORDER BY id`,
  parameters: [
    { name: "tenant", type: "string", source: "identity" },
    { name: "minimum", type: "number", source: "user" },
  ],
});
const fixture = `CREATE TABLE orders (id INTEGER, customer_id INTEGER, tenant TEXT, amount INTEGER);
  CREATE TABLE customers (id INTEGER, tenant TEXT, industry TEXT);
  INSERT INTO orders VALUES (1,1,'alpha',10),(2,1,'alpha',20),(1,1,'beta',900);
  INSERT INTO customers VALUES (1,'alpha','software'),(1,'beta','secret');`;

test(
  "SQLGlot compiles declared dialects and preserves parameter slots, literals and read-only structure",
  { skip },
  async () => {
    for (const dialect of [
      "postgres",
      "sqlite",
      "duckdb",
      "mysql",
      "trino",
      "clickhouse",
      "mssql",
      "doris",
      "starrocks",
    ] as BuiltinSqlDialect[]) {
      const template = await compileSqlDefinition(
        python,
        dialect,
        definition,
        10,
      );
      const bound = bindSqlTemplate(
        template,
        definition,
        dialect,
        { minimum: 1 },
        { tenant: "alpha'; DROP TABLE orders; --" },
        10,
      );
      assert.equal(bound.values.length, 2);
      assert.ok(bound.values.includes(1));
      assert.ok(bound.values.includes("alpha'; DROP TABLE orders; --"));
      assert.ok(!bound.text.includes("DROP TABLE"));
      assert.ok(bound.text.includes("OVER"));
      assert.equal(
        template.references.some((r) => r.table === "orders"),
        true,
      );
    }
    const forbidden = [
      "DELETE FROM orders",
      "SELECT 1; SELECT 2",
      "SELECT amount INTO copied FROM orders",
      "WITH changed AS (DELETE FROM orders RETURNING *) SELECT * FROM changed",
      "SELECT * FROM orders FOR UPDATE",
      "SELECT pg_sleep(5)",
      "SELECT * FROM read_csv('/etc/passwd')",
      "SELECT CAST(amount AS custom_type) FROM orders",
      "SELECT $1 AS value",
      "SELECT ? AS value",
      "SELECT 1 AS duplicate, 2 AS duplicate",
    ];
    for (const text of forbidden)
      await assert.rejects(
        compileSqlDefinition(python, "postgres", { text, parameters: [] }, 10),
        (error: any) =>
          typeof error.code === "string" && error.code.startsWith("SQL_"),
        text,
      );
    await assert.rejects(
      compileSqlDefinition(
        python,
        "clickhouse",
        { text: "SELECT * FROM orders SETTINGS readonly=0", parameters: [] },
        10,
      ),
    );
    await assert.rejects(
      compileSqlDefinition(
        python,
        "mysql",
        { text: "SELECT @a := 1", parameters: [] },
        10,
      ),
    );
    await assert.rejects(
      compileSqlDefinition(
        python,
        "postgres",
        {
          text: "SELECT ':tenant' AS value",
          parameters: definition.parameters,
        },
        10,
      ),
    );
  },
);

for (const engine of ["sqlite", "duckdb"] as const) {
  test(
    `${engine}: actual SQL authoring with tenant joins/windows, binding, scopes, audit and CLI`,
    { skip },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-sql-authoring-"));
      const source = join(dir, `source.${engine}`);
      if (engine === "sqlite") {
        const db = new Database(source);
        db.exec(fixture);
        db.close();
      } else {
        const db = await DuckDBInstance.create(source);
        const c = await db.connect();
        await c.run(fixture);
        c.closeSync();
        db.closeSync();
      }
      const config = {
        dataDir: join(dir, "metadata"),
        sqlPython: python,
        ...sqlTestRuntime(),
        adminToken: "sql-authoring-synthetic-admin-token",
        tokenSecret: "sql-authoring-synthetic-token-secret",
        connectionKey: Buffer.alloc(32, 3).toString("base64"),
        port: 0,
      };
      const server = await createServer(config);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const client = createClient({ baseUrl, token: config.adminToken });
      try {
        const conn = await client.createConnection({
          name: engine,
          connectionString: fileSourceUri(engine, source),
        });
        const descriptor = await client.getConnectionConnector(conn.id);
        assert.deepEqual(descriptor.sql, { dialect: engine, preview: true });
        const input = { connectionId: conn.id, sql: definition };
        const valid = await client.validateSql(input);
        assert.equal(valid.databaseExecuted, false);
        assert.equal(valid.valid, true);
        const preview = {
          ...input,
          values: { minimum: 1 },
          identity: { tenant: "alpha" },
        };
        const alpha = await client.previewSql(preview);
        assert.deepEqual(
          alpha.rows.map((r) => [
            Number(r.id),
            r.industry,
            Number(r.amount),
            Number(r.total),
          ]),
          [
            [1, "software", 10, 30],
            [2, "software", 20, 30],
          ],
        );
        assert.equal(alpha.identityMode, "author-simulation");
        assert.ok(alpha.fields.every((f) => f.nullable === null));
        assert.equal(
          alpha.fields.find((f) => f.name === "amount")?.databaseType,
          extractedSql && engine === "sqlite" ? null : "INTEGER",
        );
        assert.equal(
          alpha.fields.find((f) => f.name === "total")?.databaseType,
          engine === "sqlite" ? null : "HUGEINT",
        );
        const beta = await client.previewSql({
          ...preview,
          identity: { tenant: "beta" },
        });
        assert.deepEqual(
          beta.rows.map((r) => Number(r.total)),
          [900],
        );
        const again = await client.previewSql(preview);
        assert.deepEqual(again.rows, alpha.rows);
        const truncated = await client.previewSql({ ...preview, limit: 1 });
        assert.equal(truncated.rows.length, 1);
        assert.equal(truncated.truncated, true);
        assert.equal(
          Number(truncated.rows[0].total),
          30,
          "preview LIMIT must not change window input",
        );
        assert.equal(
          (
            await client.previewSql({
              ...preview,
              identity: { tenant: "alpha' OR '1'='1" },
            })
          ).rowCount,
          0,
        );
        await assert.rejects(
          client.previewSql({
            ...preview,
            values: { minimum: 1, tenant: "beta" },
          }),
          denied("SQL_PARAMETER_SOURCE"),
        );
        await assert.rejects(
          client.previewSql({ ...preview, identity: {} }),
          denied("SQL_PARAMETER_REQUIRED"),
        );
        await assert.rejects(
          client.previewSql({ ...preview, values: { minimum: "1" } }),
          denied("SQL_PARAMETER_TYPE"),
        );
        const marker = "sensitive-query-marker";
        const invalid = {
          connectionId: conn.id,
          sql: { text: `SELECT '${marker}' AS value FROM missing_relation` },
        };
        assert.equal(
          (await client.validateSql(invalid)).valid,
          true,
          "parse-only does not prove source access",
        );
        await assert.rejects(
          client.previewSql(invalid),
          (e: any) =>
            e.code === "DATABASE_ERROR" && !JSON.stringify(e).includes(marker),
        );
        const ds = await client.createDataset({
          connectionId: conn.id,
          name: "orders",
          schema: "main",
          table: "orders",
          columns: ["id", "tenant"],
        });
        const dash = await client.createDashboard({
          title: "SQL authoring boundary",
          charts: [
            {
              id: "orders",
              title: "Orders",
              type: "table",
              query: { datasetId: ds.id },
            },
          ],
        });
        const embed = await client.createEmbed(dash.id, {
          allowedOrigins: ["https://host.example"],
          rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
        });
        const viewer = createClient({ baseUrl, token: embed.token });
        await assert.rejects(viewer.previewSql(preview));
        const other = await client.createConnection({
          name: "other",
          connectionString: fileSourceUri(engine, source),
        });
        const author = await client.createServiceCredential({
          name: "SQL author",
          scopes: ["datasets:write", "queries:execute"],
          connectionIds: [conn.id],
          expiresIn: 300,
        });
        const agent = createClient({ baseUrl, token: author.token });
        assert.equal((await agent.previewSql(preview)).rowCount, 2);
        await assert.rejects(
          agent.previewSql({ ...preview, connectionId: other.id }),
          denied("RESOURCE_FORBIDDEN"),
        );
        const reader = await client.createServiceCredential({
          name: "query only",
          scopes: ["queries:execute"],
          connectionIds: [conn.id],
          expiresIn: 300,
        });
        await assert.rejects(
          createClient({ baseUrl, token: reader.token }).previewSql(preview),
          denied("INSUFFICIENT_SCOPE"),
        );
        await client.revokeServiceCredential(author.credential.id);
        await assert.rejects(agent.previewSql(preview), denied("UNAUTHORIZED"));
        const inputFile = join(dir, "preview.json");
        await writeFile(inputFile, JSON.stringify(preview));
        const child = spawn(
          process.execPath,
          ["packages/cli/dist/index.js", "sql", "preview", inputFile],
          {
            env: {
              ...process.env,
              FLASHBOARD_URL: baseUrl,
              FLASHBOARD_TOKEN: config.adminToken,
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        let stdout = "",
          stderr = "";
        child.stdout.on("data", (v) => (stdout += v));
        child.stderr.on("data", (v) => (stderr += v));
        assert.equal((await once(child, "close"))[0], 0, stderr);
        assert.equal(JSON.parse(stdout).rowCount, 2);
        const audit = await client.listAudit();
        assert.ok(
          audit.events.some(
            (e) =>
              e.action === "query.execute" &&
              e.target?.kind === "connection" &&
              e.outcome === "success",
          ),
        );
        const metadata = await readFile(
          join(dir, "metadata", "metadata.json"),
          "utf8",
        );
        assert.ok(!metadata.includes(marker));
        assert.ok(!metadata.includes("SUM(amount)"));
      } finally {
        server.close();
        await once(server, "close");
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}

for (const [env, dialect] of [
  ["TEST_DATABASE_URL", "postgres"],
  ["TEST_MYSQL_URL", "mysql"],
  ["TEST_MARIADB_URL", "mysql"],
  ["TEST_CLICKHOUSE_URL", "clickhouse"],
  ["TEST_TRINO_URL", "trino"],
] as const) {
  test(
    `${dialect}/${env}: real registered engine SQL preview uses bound parameters and read-only executor`,
    {
      skip: skip || (!process.env[env] && `Set ${env} to a dedicated fixture`),
    },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-sql-engine-"));
      const server = await createServer({
        dataDir: dir,
        sqlPython: python,
        ...sqlTestRuntime(),
        adminToken: "sql-engine-synthetic-admin-token-32",
        tokenSecret: "sql-engine-synthetic-signing-token",
        connectionKey: Buffer.alloc(32, 8).toString("base64"),
        port: 0,
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const client = createClient({
        baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        token: "sql-engine-synthetic-admin-token-32",
      });
      try {
        const uri = new URL(process.env[env]!);
        if (env === "TEST_MYSQL_URL" && process.env.TEST_MYSQL_PUBLIC_KEY_PATH)
          uri.searchParams.set(
            "serverPublicKey",
            await readFile(process.env.TEST_MYSQL_PUBLIC_KEY_PATH, "utf8"),
          );
        const conn = await client.createConnection({
          name: "dedicated fixture",
          connectionString: uri.href,
        });
        const result = await client.previewSql({
          connectionId: conn.id,
          sql: {
            text: "WITH x AS (SELECT CAST(:amount AS INTEGER) AS amount) SELECT amount, SUM(amount) OVER () AS total FROM x",
            parameters: [{ name: "amount", type: "number", source: "user" }],
          },
          values: { amount: 42 },
        });
        assert.equal(Number(result.rows[0].amount), 42);
        assert.equal(Number(result.rows[0].total), 42);
        assert.ok(
          result.fields.every(
            (f) =>
              typeof f.databaseType === "string" && f.databaseType.length > 0,
          ),
        );
        const empty = await client.previewSql({
          connectionId: conn.id,
          sql: {
            text: "SELECT CAST(:amount AS INTEGER) AS amount WHERE 1=0",
            parameters: [{ name: "amount", type: "number", source: "user" }],
          },
          values: { amount: 42 },
        });
        assert.equal(empty.rowCount, 0);
        assert.equal(
          empty.fields[0].databaseType,
          result.fields[0].databaseType,
        );
        if (dialect === "mysql") {
          // Fix precision so this exercises only nullability. MariaDB changes
          // integer display width for CASE expressions; that is a separate
          // wire-contract change and must not be normalized away in the driver.
          const definition = {
            name: "Nullability contract",
            connectionId: conn.id,
            columns: ["amount"],
            sql: {
              text: "SELECT CAST(42 AS DECIMAL(18,2)) AS amount WHERE :flag>=0",
              parameters: [
                {
                  name: "flag",
                  type: "number" as const,
                  source: "user" as const,
                },
              ],
            },
            validation: { values: { flag: 1 } },
          };
          const dataset = await client.createDataset(definition);
          assert.equal(dataset.fields?.[0].nullable, false);
          const dashboard = await client.createDashboard({
            title: "Non-null amount",
            charts: [
              {
                id: "total",
                title: "Total",
                type: "metric",
                y: "total",
                query: {
                  datasetId: dataset.id,
                  parameters: { flag: 1 },
                  metrics: [{ op: "sum", field: "amount", as: "total" }],
                },
              },
            ],
          });
          const nullable = {
            ...definition,
            sql: {
              ...definition.sql,
              text: "SELECT CASE WHEN :flag>0 THEN CAST(42 AS DECIMAL(18,2)) ELSE NULL END AS amount",
            },
          };
          const preview = await client.previewSql({
            connectionId: conn.id,
            sql: nullable.sql,
            values: { flag: 1 },
          });
          assert.equal(
            preview.fields[0].databaseType,
            dataset.fields?.[0].databaseType,
          );
          assert.equal(preview.fields[0].nullable, true);
          await assert.rejects(
            client.updateDataset(dataset.id, nullable, {
              expectedVersion: (
                await client.getAssetRevision("dataset", dataset.id)
              ).version,
            }),
            (error: unknown) =>
              error instanceof ApiError &&
              error.code === "SQL_FIELD_CONTRACT_CHANGED",
          );
          await client.deleteDashboard(dashboard.id);
          await client.deleteDataset(dataset.id);
        }
      } finally {
        server.close();
        await once(server, "close");
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}
