# Validate and preview an analytical SQL query

Development increment: these commands are implemented in the working source, but are not yet in the public 0.1.3 packages or images. Saving SQL as a dataset and executing it from an embedded dashboard are still being implemented. Existing table datasets and embedded dashboards retain their existing contract.

Use this workflow when your analysis needs a JOIN, CTE or window calculation before you build a chart. Your coding agent uses a modeling credential; the person viewing an embedded dashboard does not receive SQL authoring access.

## 1. Check your connection

Run `flashboard connections connector CONNECTION_ID`. A descriptor with `sql: {"dialect":"postgres","preview":true}` declares the adapter's SQL preview interface. It does not prove that the compiler is configured, the database is reachable or your SQL is valid.

This increment wires the existing native PostgreSQL, SQLite, DuckDB, MySQL-family, ClickHouse and Trino executors to the same compiler. The SQL Server and extracted Python connector executors do not yet expose this interface and return `SQL_UNSUPPORTED`. This does not remove their existing structured-query capabilities. Native dialect extensions remain subject to the parser and the analytical function allowlist; arbitrary SQL is not automatically portable.

For source development, install the pinned compiler in a private virtual environment and start the server with its interpreter:

```sh
python3 -m venv .test-runtime/sql-compiler
.test-runtime/sql-compiler/bin/pip install --require-hashes -r apps/sql/requirements.lock
export SQL_PYTHON="$PWD/.test-runtime/sql-compiler/bin/python"
npm run build
npm run dev:server
```

The updated Dockerfile includes this runtime separately from the optional connector dependencies. This source change is not a claim that a new image has been published. The parser needs no database credentials, API keys, network access or model service.

## 2. Write SQL with explicit parameters

After catalog discovery, use your actual table and column names. The following example assumes the existing sales tutorial's `sales` table contains `country`, `revenue` and `tenant_id`. Qualify the table with your database's schema when necessary.

Save this as `sales-sql.json`, replacing `CONNECTION_ID`:

```json
{
  "connectionId": "CONNECTION_ID",
  "sql": {
    "text": "WITH scoped AS (SELECT country, revenue FROM sales WHERE tenant_id = :tenant) SELECT country, SUM(revenue) AS revenue FROM scoped WHERE revenue >= :minimum GROUP BY country ORDER BY country",
    "parameters": [
      { "name": "tenant", "type": "string", "source": "identity" },
      { "name": "minimum", "type": "number", "source": "user" }
    ]
  }
}
```

Run:

```sh
flashboard sql validate sales-sql.json
```

Successful validation returns `valid: true`, the selected dialect, declared parameters and parsed table references. **`databaseExecuted: false` means the database has not checked the tables, permissions or field types.** References can include CTE names; they are not complete lineage or proof of authorization.

Use named value parameters (`:tenant`), not interpolated strings, table-name parameters, `$1`, `?` or session variables. Every declaration must appear in the SQL and every SQL parameter must be declared. Types are `string`, `number`, `boolean`, `date` (ISO calendar date) and `timestamp` (ISO timestamp with an offset). Null requires `nullable: true`; parameters have no implicit defaults. Use a string with an explicit database decimal cast when a numeric value cannot be represented precisely as a JavaScript number.

## 3. Preview real results

Copy the document to `sales-preview.json` and add these top-level fields:

```json
{
  "values": { "minimum": 0 },
  "identity": { "tenant": "alpha" },
  "limit": 20
}
```

Keep `connectionId` and `sql` from the previous document, then run:

```sh
flashboard sql preview sales-preview.json
```

The response includes columns, rows, row count, `truncated` and field metadata. `databaseType: null` and `nullable: null` currently mean **unknown**, including for empty results; they are not inferred from a small sample. The maximum preview is 100 rows, default 20. An extra probe row detects truncation. The bound is applied outside the authored query so the preview size does not change the input to an aggregate or window calculation.

`identityMode: "author-simulation"` identifies this author-only operation. An authorized author chooses a sample identity to test the SQL; this does not authenticate a user or establish tenant isolation. Passing `tenant` through `values` instead of `identity` fails with `SQL_PARAMETER_SOURCE`. Missing and mistyped values fail with `SQL_PARAMETER_REQUIRED` and `SQL_PARAMETER_TYPE`, without echoing values.

For multi-tenant JOINs, scope each relevant input correctly and join on tenant as well as the business key when those keys are not globally unique. A correct final tenant filter cannot repair a window or aggregate that already combined tenants. The compiler does not prove the author's policy correct. Use restricted database credentials and database-native isolation where appropriate. Runtime host-signed identity binding remains part of the upcoming saved-SQL dataset work.

## Agent and backend integration

| Operation               | HTTP                     | SDK                         | Service scopes                         |
| ----------------------- | ------------------------ | --------------------------- | -------------------------------------- |
| Validate structure      | `POST /api/sql/validate` | `client.validateSql(input)` | `datasets:write`                       |
| Execute bounded preview | `POST /api/sql/preview`  | `client.previewSql(input)`  | `datasets:write` and `queries:execute` |

Both operations also require access to the connection ID. Embed tokens cannot call either operation. The preview rechecks service credential authorization after asynchronous parsing and before execution. Already-running queries are not cancelled by credential revocation.

Use `flashboard schema sqlValidate` and `flashboard schema sqlPreview` to discover the JSON inputs. CLI arguments and JSON documents use the existing size limits and error envelope. Query preview audit records contain the actor, request ID, connection ID and outcome, without SQL, values or result rows. They share the [bounded audit journal](ASSET_AUDIT.md).

## Execution limits and troubleshooting

The compiler accepts a single SELECT or read-only set operation, including nested queries, CTEs and windows. It rejects data changes, SELECT INTO, locking reads, session changes, external table functions, custom casts and functions outside its explicit analytical allowlist. Common aggregates, numeric/string functions, casts, CASE, date operations and ranking/window functions are included; the exact pinned set is maintained in `apps/sql/compiler.py`. A database may still reject an allowed function or operand type.

The parser uses SQLGlot AST parsing and same-dialect generation with unsupported-generation errors enabled. SQL is limited to 32 KiB of text, 5,000 AST nodes and a five-second compiler deadline. The existing eight-operation admission bound includes parsing. Preview execution retains each adapter's read-only controls, query deadline and result budget. Database SELECT/function grants remain mandatory; a parser is not a sandbox for privileged database routines or unsafe database views. Large individual driver allocations remain outside the decoded-result budget.

| Code                                                | Next step                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `SQL_COMPILER_UNAVAILABLE`                          | Verify `SQL_PYTHON` and install the pinned requirements in that interpreter.                                                    |
| `SQL_COMPILER_TIMEOUT` / `SQL_TOO_COMPLEX`          | Simplify the query; move reusable preparation into a database view if appropriate.                                              |
| `SQL_INVALID`                                       | Check syntax against the connection's actual dialect.                                                                           |
| `SQL_READ_ONLY_REQUIRED`                            | Remove writes, locks, session settings or additional statements.                                                                |
| `SQL_FUNCTION_UNSUPPORTED` / `SQL_TYPE_UNSUPPORTED` | Use supported analytical functions or built-in casts; do not bypass the check with string interpolation.                        |
| `SQL_PARAMETER_MISMATCH`                            | Match declared names with named placeholders, including inside CTEs.                                                            |
| `SQL_OUTPUT_FIELDS`                                 | Give output expressions unique aliases; expose at most 200 columns.                                                             |
| `DATABASE_ERROR`                                    | Inspect the structured database failure, source schema, read-only grants and operand types. Raw SQL/driver errors are withheld. |

## Reuse and verification

[SQLGlot](https://github.com/tobymao/sqlglot) 30.40.0 is a pinned MIT dependency; its original notice is retained at [SQLGLOT_LICENSE.txt](../apps/sql/SQLGLOT_LICENSE.txt). We reuse its parser, AST traversal and dialect generator rather than writing a SQL grammar. Parameter values stay in Node and use the existing adapter bind mechanisms. The disposable Python transport reuses the existing connector worker transport, without importing the originating BI framework.

`tests/sql-authoring.test.ts` exercises actual SQLite and DuckDB data with overlapping tenant business IDs, JOINs, window totals, identity simulation, repeated identities, hostile values, truncation, service scopes, audit and the built CLI. Other engine cases require their dedicated fixture environment variables. Parser-only dialect tests are explicitly separate from real-engine tests. CI configures the pinned compiler; local passing tests are not remote CI evidence. Saving SQL datasets, trustworthy field type discovery, host-signed runtime identity, SQL dependency compatibility and browser embedding are still outstanding P1 work.
