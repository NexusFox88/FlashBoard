import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { UpstreamExecutor } from "../apps/server/src/data/upstream.js";
import { databaseExecution } from "../apps/server/src/data/execution-context.js";
import {
  authorTrace,
  type AuthorTrace,
} from "../apps/server/src/data/author-diagnostics.js";
import type { BoundStatement } from "../apps/server/src/data/sql-authoring.js";

test(
  "extracted compiled statements keep diagnostics private, classify failures and cancel the real worker",
  { skip: !process.env.CONNECTOR_PYTHON },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "fb-extracted-statement-"));
    const path = join(directory, "source.sqlite");
    new Database(path).close();
    const credential = `sqlite:///${path}`;
    try {
      const executor = new UpstreamExecutor(process.env.CONNECTOR_PYTHON!);
      await executor.ready();
      assert.equal(executor.describe(credential).sql?.dialect, "sqlite");
      assert.equal(
        executor.sqlDialectFor("mysql://private-user:private-password@host/db"),
        undefined,
      );
      const secret = "private-identity-never-recorded";
      const statement: BoundStatement = {
        text: "SELECT ? AS value",
        values: [secret],
        limit: 1,
        bindings: { segments: ["SELECT ", " AS value"], values: [secret] },
      };
      const trace: AuthorTrace = { statements: [] };
      const result = await authorTrace.run(trace, () =>
        executor.executeStatement(credential, statement),
      );
      assert.equal(result.rows[0].value, secret);
      assert.deepEqual(trace.statements, [
        {
          sql: "SELECT ? AS value",
          truncated: false,
          parameters: ["string"],
          parameterCount: 1,
        },
      ]);
      assert.ok(!JSON.stringify(trace).includes(secret));
      await assert.rejects(
        executor.executeStatement(credential, {
          text: statement.text,
          values: statement.values,
          limit: 1,
        }),
        /binding boundaries required/,
      );
      await assert.rejects(
        executor.executeStatement("trino://private@host/db", statement),
        { code: "SQL_UNSUPPORTED" },
      );
      const missing = "SELECT private_missing_field FROM private_missing_table";
      await assert.rejects(
        executor.executeStatement(credential, {
          text: missing,
          values: [],
          limit: 1,
          bindings: { segments: [missing], values: [] },
        }),
        (error: any) => {
          assert.equal(error.reason, "invalid_query");
          assert.ok(!JSON.stringify(error).includes("private_missing"));
          return true;
        },
      );
      const slow =
        "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<1000000000) SELECT SUM(x) AS total FROM n";
      await assert.rejects(
        databaseExecution.run(AbortSignal.timeout(250), () =>
          executor.executeStatement(credential, {
            text: slow,
            values: [],
            limit: 1,
            bindings: { segments: [slow], values: [] },
          }),
        ),
        { reason: "cancelled" },
      );
      assert.equal(
        (await executor.executeStatement(credential, statement)).rows[0].value,
        secret,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
