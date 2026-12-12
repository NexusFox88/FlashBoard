import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { DuckDBInstance } from "@duckdb/node-api";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError, type DatasetInput } from "@flash_board/client";

for (const engine of ["sqlite", "duckdb", "postgres"] as const) {
  test(
    `${engine}: empty SQL result types, field drift, dependent dashboard compatibility and viewer disclosure`,
    {
      skip: !process.env.SQL_PYTHON
        ? "Requires SQL_PYTHON"
        : engine === "postgres" && !process.env.TEST_DATABASE_URL
          ? "Requires dedicated PostgreSQL fixture"
          : false,
    },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fb-sql-fields-"));
      const source = join(dir, `source.${engine}`);
      const writeSource = async (sql: string, path = source) => {
        if (engine === "sqlite") {
          const db = new Database(path);
          try {
            db.exec(sql);
          } finally {
            db.close();
          }
        } else if (engine === "duckdb") {
          const db = await DuckDBInstance.create(path);
          const connection = await db.connect();
          try {
            await connection.run(sql);
          } finally {
            connection.closeSync();
            db.closeSync();
          }
        }
      };
      if (engine !== "postgres")
        await writeSource(
          "CREATE TABLE entries(amount INTEGER NOT NULL, category TEXT); INSERT INTO entries VALUES(12,'US')",
        );
      const server = await createServer({
        dataDir: join(dir, "state"),
        port: 0,
        sqlPython: process.env.SQL_PYTHON,
        adminToken: "field-test-private-admin-token-32-characters",
        tokenSecret: "field-test-private-signature-32-characters",
        connectionKey: Buffer.alloc(32, 6).toString("base64"),
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const client = createClient({
        baseUrl,
        token: "field-test-private-admin-token-32-characters",
      });
      const denied = (code: string) => (error: unknown) =>
        error instanceof ApiError && error.code === code;
      try {
        const connection = await client.createConnection({
          name: engine,
          connectionString:
            engine === "postgres"
              ? process.env.TEST_DATABASE_URL!
              : `${engine}://${source}`,
        });
        const from = engine === "postgres" ? "public.sales" : "entries";
        const amount = engine === "postgres" ? "revenue" : "amount";
        const category = engine === "postgres" ? "country" : "category";
        const sql = {
          text: `SELECT ${amount} AS amount, ${category} AS category FROM ${from} WHERE 1=0`,
          parameters: [],
        };
        const preview = await client.previewSql({
          connectionId: connection.id,
          sql,
        });
        assert.equal(preview.rowCount, 0);
        const expectedType =
          engine === "postgres" ? "numeric(12,2)" : "INTEGER";
        assert.equal(preview.fields[0].databaseType, expectedType);
        // Base-table NOT NULL does not prove nullability after arbitrary joins/expressions.
        assert.equal(preview.fields[0].nullable, null);
        const input: DatasetInput = {
          name: "Typed source",
          connectionId: connection.id,
          columns: ["amount", "category"],
          sql,
        };
        const dataset = await client.createDataset(input);
        assert.equal(dataset.fields?.[0].databaseType, expectedType);
        const chart = {
          id: "total",
          title: "Total",
          type: "metric" as const,
          y: "total",
          query: {
            datasetId: dataset.id,
            metrics: [{ op: "sum" as const, field: "amount", as: "total" }],
          },
        };
        const dashboard = await client.createDashboard({
          title: "Contract",
          charts: [chart],
        });
        const session = await client.createEmbed(dashboard.id, {
          allowedOrigins: ["https://renderer.example"],
        });
        const viewer = createClient({
          baseUrl,
          token: session.token,
          fetch: (url, options) =>
            fetch(url, {
              ...options,
              headers: {
                ...options?.headers,
                Origin: "https://renderer.example",
              },
            }),
        });
        const result = await viewer.queryChart(dashboard.id, "total");
        assert.equal(Object.hasOwn(result, "fields"), false);
        assert.equal(result.rows[0].total, null);
        const changed = {
          ...input,
          sql: {
            text: `SELECT CAST(${amount} AS VARCHAR) AS amount, ${category} AS category FROM ${from} WHERE 1=0`,
            parameters: [],
          },
        };
        const before = await client.getAssetRevision("dataset", dataset.id);
        await assert.rejects(
          client.updateDataset(dataset.id, changed, {
            expectedVersion: (
              await client.getAssetRevision("dataset", dataset.id)
            ).version,
          }),
          (error: unknown) => {
            assert.ok(denied("SQL_FIELD_CONTRACT_CHANGED")(error));
            assert.deepEqual(
              (error as ApiError).details &&
                ((error as ApiError).details as { dashboardIds: string[] })
                  .dashboardIds,
              [dashboard.id],
            );
            return true;
          },
        );
        assert.deepEqual(
          await client.getAssetRevision("dataset", dataset.id),
          before,
        );
        assert.equal(
          (await viewer.queryChart(dashboard.id, "total")).rows[0].total,
          null,
        );
        // A field referenced only inside an authored predicate is still a dependency.
        await client.updateDashboard(
          dashboard.id,
          {
            title: "Predicate",
            charts: [
              {
                ...chart,
                query: {
                  datasetId: dataset.id,
                  metrics: [{ op: "count", as: "total" }],
                  where: { any: [{ field: "amount", op: "gt", value: 0 }] },
                },
              },
            ],
          },
          {
            expectedVersion: (
              await client.getAssetRevision("dashboard", dashboard.id)
            ).version,
          },
        );
        await assert.rejects(
          client.updateDataset(dataset.id, changed, {
            expectedVersion: (
              await client.getAssetRevision("dataset", dataset.id)
            ).version,
          }),
          denied("SQL_FIELD_CONTRACT_CHANGED"),
        );
        // Changing an unused selected field is allowed once consumers no longer rely on it.
        await client.updateDashboard(
          dashboard.id,
          {
            title: "Count",
            charts: [
              {
                ...chart,
                query: {
                  datasetId: dataset.id,
                  metrics: [{ op: "count", as: "total" }],
                },
              },
            ],
          },
          {
            expectedVersion: (
              await client.getAssetRevision("dashboard", dashboard.id)
            ).version,
          },
        );
        await client.updateDataset(dataset.id, changed, {
          expectedVersion: (
            await client.getAssetRevision("dataset", dataset.id)
          ).version,
        });
        const stored = (await client.listDatasets()).find(
          (d) => d.id === dataset.id,
        )!;
        assert.equal(
          stored.fields?.[0].databaseType,
          engine === "sqlite"
            ? null
            : engine === "postgres"
              ? "character varying"
              : "VARCHAR",
        );
        await client.deleteDashboard(dashboard.id);
        await client.updateDataset(dataset.id, input, {
          expectedVersion: (
            await client.getAssetRevision("dataset", dataset.id)
          ).version,
        });
        if (engine !== "postgres") {
          const replacement = join(dir, `replacement.${engine}`);
          await writeSource(
            "CREATE TABLE entries(amount TEXT, category TEXT)",
            replacement,
          );
          await assert.rejects(
            client.updateConnection(connection.id, {
              connectionString: `${engine}://${replacement}`,
            }),
            denied("INCOMPATIBLE_CONNECTION"),
          );
          assert.equal(
            (await client.checkDataset(dataset.id)).status,
            "ok",
            "rejected type-changing connection keeps the original source",
          );
          await writeSource(
            "DROP TABLE entries; CREATE TABLE entries(amount TEXT, category TEXT); INSERT INTO entries VALUES('12','US')",
          );
          const check = await client.checkDataset(dataset.id);
          assert.equal(check.status, "drifted");
          assert.deepEqual(check.missingColumns, []);
          assert.equal(check.changedFields?.[0].name, "amount");
          assert.equal(check.changedFields?.[0].before.databaseType, "INTEGER");
          assert.equal(
            check.changedFields?.[0].after.databaseType,
            engine === "sqlite" ? "TEXT" : "VARCHAR",
          );
        }
        // Driver result metadata, rather than base columns, describes NULL introduced by LEFT JOIN.
        const joined = await client.previewSql({
          connectionId: connection.id,
          sql: {
            text: `SELECT b.${amount} AS amount FROM ${from} a LEFT JOIN ${from} b ON 1=0`,
            parameters: [],
          },
        });
        assert.ok(joined.rowCount > 0);
        assert.ok(joined.rows.every((r) => r.amount === null));
        assert.equal(joined.fields[0].nullable, null);
      } finally {
        server.close();
        await once(server, "close");
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}
