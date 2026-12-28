# Turn SQL into an embedded dashboard

Use a table dataset when a row already represents the fact you want to count. Use SQL when you need to change that grain. For example, reduce order lines to one row per tenant and order before computing average order value. Keep the tenant column in the output for [viewer policies](embed/row-level-security.md). Check the supported routes for 0.8.1 below.

For a grouped sum such as revenue by country, [query a metric directly](QUERY_ANALYTICS.md). The [Next.js + PostgreSQL example](AGENT_EMBEDDING.md) lets you check the result against five orders before you add custom SQL.

Use this workflow when your analysis needs a JOIN, CTE or window calculation before you build a chart. Your coding agent uses a modeling credential; the person viewing an embedded dashboard does not receive SQL authoring access.

## 1. Check your connection

Run `flashboard connections connector CONNECTION_ID`. A descriptor with `sql: {"dialect":"postgres","preview":true}` declares the adapter's SQL preview interface. It does not prove that the compiler is configured, the database is reachable or your SQL is valid.

The **default 0.8.1 image** supports SQL datasets through extracted PostgreSQL (`postgresql` / `postgresql+psycopg2`), SQLite (`sqlite` / `sqlite+pysqlite`) and DuckDB (`duckdb`). Its Trino profile includes those same base routes; the extracted Trino route itself does not support SQL authoring.

The **native 0.8.1 image** supports PostgreSQL, SQLite, DuckDB, MySQL-family, ClickHouse and Trino SQL routes. Native SQL Server and other extracted routes return `SQL_UNSUPPORTED`; their existing structured table queries remain available. Inspect the saved connection's descriptor rather than inferring support from the image name.

All supported routes use the same authoring commands, signed identity parameters and outer filters. PostgreSQL, SQLite and DuckDB also support same-statement semantic grain checks. If you are still on the default **0.2.0** image, upgrade to 0.8.1 before following this SQL workflow; that older extracted runtime does not expose SQL authoring.

Dialect extensions remain subject to the parser and the analytical function allowlist; arbitrary SQL is not automatically portable.

For source development, install the pinned compiler in a private virtual environment and start the server with its interpreter:

```sh
python3 -m venv .test-runtime/sql-compiler
.test-runtime/sql-compiler/bin/pip install --require-hashes -r apps/sql/requirements.lock
export SQL_PYTHON="$PWD/.test-runtime/sql-compiler/bin/python"
npm run build
npm run dev:server
```

The updated Dockerfile includes this runtime separately from the optional connector dependencies. All 0.8.1 image profiles include the pinned SQL compiler. The parser needs no database credentials, API keys, network access or model service.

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

The response includes columns, rows, row count, `truncated` and field metadata. Field types come from the database driver, including when zero rows match. `databaseType: null` and `nullable: null` currently mean **unknown**, including for empty results; they are not inferred from a small sample. The maximum preview is 100 rows, default 20. An extra probe row detects truncation. The bound is applied outside the authored query so the preview size does not change the input to an aggregate or window calculation.

`identityMode: "author-simulation"` identifies this author-only operation. An authorized author chooses a sample identity to test the SQL; this does not authenticate a user or establish tenant isolation. Passing `tenant` through `values` instead of `identity` fails with `SQL_PARAMETER_SOURCE`. Missing and mistyped values fail with `SQL_PARAMETER_REQUIRED` and `SQL_PARAMETER_TYPE`, without echoing values.

For multi-tenant JOINs, scope each relevant input correctly and join on tenant as well as the business key when those keys are not globally unique. A correct final tenant filter cannot repair a window or aggregate that already combined tenants. The compiler does not prove the author's policy correct. Use restricted database credentials and database-native isolation where appropriate. At runtime, the host backend supplies these identity parameters in the signed embed session, as shown below.

### What field metadata guarantees

| Executor     | `databaseType`                                                                                            | `nullable`                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| PostgreSQL   | Native output OID/type modifier formatted by `pg_catalog.format_type`, preserving numeric precision/scale | Unknown: result descriptions do not establish expression nullability |
| DuckDB       | Driver logical type, including decimal precision/scale and nested types                                   | Unknown                                                              |
| SQLite       | Driver-reported declared type for direct source columns; expressions may be unknown                       | Unknown                                                              |
| MySQL family | Wire type plus length, decimals, charset and signedness; extended type name when supplied                 | The result's NOT_NULL flag, when available                           |
| ClickHouse   | Result metadata type, including Nullable/LowCardinality wrappers                                          | True for a result Nullable wrapper; otherwise unknown                |
| Trino        | Native result column type                                                                                 | Unknown                                                              |

These are source-native descriptions, not a portable semantic type system. SQLite's declared type is not a guarantee about every stored value in a dynamically typed table. A base column being NOT NULL does not prove a joined or computed output non-null. No type or nullability is inferred from a sample row. Author SQL previews and dataset descriptors expose this information; embedded chart query responses do not expose the additional type metadata.

## 4. Save a reusable dataset

Save `sales-dataset.json` with the same connection and SQL definition. Add a name, the output fields charts may use, and a temporary validation context:

```json
{
  "name": "Revenue by country",
  "connectionId": "CONNECTION_ID",
  "columns": ["country", "revenue"],
  "sql": {
    "text": "WITH scoped AS (SELECT country, revenue FROM sales WHERE tenant_id = :tenant) SELECT country, SUM(revenue) AS revenue FROM scoped WHERE revenue >= :minimum GROUP BY country",
    "parameters": [
      { "name": "tenant", "type": "string", "source": "identity" },
      { "name": "minimum", "type": "number", "source": "user" }
    ]
  },
  "validation": {
    "values": { "minimum": 0 },
    "identity": { "tenant": "alpha" }
  }
}
```

```sh
flashboard datasets create sales-dataset.json
```

Copy the returned dataset ID for the next step. Creation executes a bounded query against the actual source, checks unique result aliases and verifies that every selected column exists. `validation` supplies sample values for this check; it is **not saved in metadata or returned in the dataset**. The SQL definition and selected field descriptors are saved. Only explicitly registered fields can be used by charts or filters.

SQL datasets cannot also contain `schema`, `table` or structured `joins`. Put the required JOIN in the SQL, or keep using a table dataset. SQL datasets are logical saved queries, not materialized database views: each chart executes the source query and its outer analysis. A saved query that already aggregates by country cannot later provide order-level details or dates it discarded.

For reusable business metrics above a row-level dataset, see [semantic views](SEMANTIC_VIEWS.md). A dataset already aggregated by country cannot recover the order grain needed for order counts.

## 5. Build a chart from that dataset

Save `sales-dashboard.json`, replacing `DATASET_ID`:

```json
{
  "title": "Customer revenue",
  "charts": [
    {
      "id": "revenue",
      "title": "Revenue by country",
      "type": "bar",
      "query": {
        "datasetId": "DATASET_ID",
        "parameters": { "minimum": 0 },
        "dimensions": ["country"],
        "metrics": [{ "field": "revenue", "op": "sum", "as": "revenue" }]
      },
      "x": "country",
      "y": "revenue"
    }
  ],
  "filters": [{ "field": "country", "label": "Country", "type": "text" }]
}
```

```sh
flashboard dashboard check sales-dashboard.json
flashboard dashboard create sales-dashboard.json
```

Chart definitions save **user parameters only**. Missing required user parameters prevent saving. Identity values cannot be saved inside a chart; they come from the host at view time. Preflight checks structure and references without executing the database. To check actual values before embedding, run `flashboard query query.json` with the chart's query plus a top-level `identity` sample. `schema queryExecution` describes that author-only input; `schema query` describes the persistable query and `query validate` input.

The renderer's field filters operate on the saved SQL's output. They do not rewrite an inner CTE or change the inputs to an already calculated window. The chart query/CSV API and SDK also accept `parameters` to override declared user parameters; no parameter control UI is added by this increment. Declare authorization inputs as `identity`, never as user parameters, because viewers may change user parameters.

## 6. Bind your logged-in user and embed

The host backend authenticates the application session, looks up that user's tenant access, and issues an embed session:

```ts
const session = await client.createEmbed(dashboardId, {
  allowedOrigins: ["https://analytics.example.com"],
  identity: {
    [datasetId]: { tenant: authorizedTenantId },
  },
});
```

`authorizedTenantId` must come from verified application state. Do not copy an identity, dashboard ID or policy from the browser request. `allowedOrigins` contains the **renderer document's origin**; the host page's framing policy is configured separately. Return only the session URL and expiry to the browser and use the standard iframe/session integration from [authenticated embedding](EMBEDDING.md).

Identity is keyed by dataset ID so a dashboard can use multiple SQL datasets with different parameter names. Session issuance rejects unrelated datasets, wrong types, user parameters passed as identity, and missing required identity values. Every chart execution combines the saved query, permitted viewer filters and user parameters with this signed identity. The chart endpoint does not accept an identity override. JSON queries and CSV exports use the same path. Refresh sessions through the backend after rechecking the current user's permissions.

For the generated backend helper `authenticated-session.mjs`, return identity from `authorize(principal)` and forward the resulting grant from `issue`:

```ts
const sessionHandler = createAuthenticatedSessionHandler({
  hostOrigin: "https://app.example.com",
  authenticate: readVerifiedApplicationSession,
  authorize: async (principal) => {
    const membership = await lookupCurrentMembership(principal.userId);
    if (!membership) return null;
    return {
      dashboardId,
      rowFilters: [],
      identity: { [datasetId]: { tenant: membership.tenantId } },
    };
  },
  issue: (grant) =>
    client.createEmbed(grant.dashboardId, {
      allowedOrigins: ["https://analytics.example.com"],
      rowFilters: grant.rowFilters,
      identity: grant.identity,
    }),
});
```

The authentication and membership callbacks belong to your application. The helper ignores request-body policy JSON. In the generated OIDC host, the server-owned permissions grant can include `identity` and an explicit `rowFilters` array; when `rowFilters` is absent it retains the tutorial's `tenant_id` restriction. In the local-only starter, `FLASHBOARD_IDENTITY` accepts the equivalent JSON map; set `FLASHBOARD_ROW_FILTERS=[]` when tenant isolation is entirely inside the reviewed SQL. This local environment is not an application login system.

A signed session is readable by its bearer; do not put passwords, API keys or other secrets in identity values. These values are authorization context, not an encrypted secret store. Session expiry, exact renderer Origin, dashboard revision and revocation checks remain mandatory. Saving a changed SQL definition or rotating its connection invalidates prior dashboard sessions.

## 7. Check and update without silently breaking charts

```sh
flashboard datasets check DATASET_ID validation.json
flashboard asset dataset DATASET_ID
flashboard datasets update DATASET_ID sales-dataset.json --if-version 1
```

`validation.json` contains just `values` and `identity`, as above. The source check reports missing registered fields, current `fields`, `changedFields` with before/after descriptors, and dependent dashboards; it does not silently rewrite the dataset. A known native type changing (including becoming unknown), or a known non-null field becoming nullable/unknown, marks the dataset as drifted. Updating requires the complete new dataset input, including temporary validation values when the SQL has parameters. Removing a field used by a saved chart or changing a user parameter incompatibly returns `DATASET_IN_USE`. A changed type or weakened nullability used by a saved chart or dashboard filter returns `SQL_FIELD_CONTRACT_CHANGED`, with the field differences. References inside conditional aggregates and nested predicates count too; an implicit all-fields table chart depends on all selected fields. Move consumers to a reviewed replacement dataset or update their definitions before changing the contract. Unused selected fields may change. Stale numeric versions return `REVISION_CONFLICT`; reload and merge before retrying.

When replacing connection credentials, include `sqlValidation: {"DATASET_ID": {"values": {...}, "identity": {...}}}` in `connections update CONNECTION_ID update.json` for each parameterized SQL dataset on that connection. The server tests the candidate connection and executes each saved SQL definition before committing it. Validation contexts are discarded. Concurrent dataset/connection changes abort the update; unknown dataset keys are rejected. A connection rename alone requires no SQL execution. Field names and known native types/nullability must remain compatible for connection replacement. Native types are compared exactly; even a possible widening is not automatically accepted. Definitions saved by earlier development code with unknown fields acquire a baseline on their next validated update; unknown information cannot establish earlier type safety. Parameter-dependent output types may require explicit casts to establish a stable contract. Use semantic view usage and release checks to review dependent metrics and charts.

## Agent and backend integration

| Operation                        | HTTP                                          | SDK                              | Required service scopes                                  |
| -------------------------------- | --------------------------------------------- | -------------------------------- | -------------------------------------------------------- |
| Validate SQL structure           | `POST /api/sql/validate`                      | `validateSql(input)`             | `datasets:write`                                         |
| Execute bounded SQL preview      | `POST /api/sql/preview`                       | `previewSql(input)`              | `datasets:write`, `queries:execute`                      |
| Save/update SQL dataset          | `POST /api/datasets`, `PUT /api/datasets/:id` | `createDataset`, `updateDataset` | `datasets:write`, `queries:execute`                      |
| Check SQL source                 | `POST /api/datasets/:id/check`                | `checkDataset(id, validation)`   | `datasets:read`, `datasets:write`, `queries:execute`     |
| Execute an author query          | `POST /api/query`                             | `query(input)`                   | `queries:execute`                                        |
| Replace a connection used by SQL | `PUT /api/connections/:id`                    | `updateConnection`               | `connections:write`, `datasets:write`, `queries:execute` |

Connection scopes apply to every operation. Embedded viewers can only read their scoped dashboard and execute its saved charts; they cannot use SQL authoring or modeling endpoints. The service rechecks credentials and resource revisions around asynchronous work. Already-running database reads are not forcibly cancelled on revocation.

Use `flashboard schemas` for discoverable inputs, including `dataset`, `sqlValidate`, `sqlPreview`, `queryExecution`, `chartQuery`, `connectionUpdate` and `embed`. Query audits record the actor, request ID, target and outcome, without SQL, sample identity, parameter values or result rows. See [bounded audit journal](ASSET_AUDIT.md).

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

`tests/sql-authoring.test.ts` exercises actual SQLite and DuckDB data with overlapping tenant business IDs, JOINs, window totals, identity simulation, repeated identities, hostile values, truncation, service scopes, audit and the built CLI. Other engine cases require their dedicated fixture environment variables. Parser-only dialect tests are explicitly separate from real-engine tests. CI configures the pinned compiler; local passing tests are not remote CI evidence. `tests/sql-datasets.test.ts` adds both metadata backends, persistent SQL datasets, signed identities, outer-query binding order, parameter tampering, host-policy forwarding, CSV, conditional updates, connection replacement and restart. The PostgreSQL browser fixture also supports `BROWSER_SQL_DATASET=1` for the same iframe, filtering, export and renewal regression used by table datasets. `tests/sql-fields.test.ts` checks empty-result types, known-to-unknown/type changes, nested-predicate dependencies, unused-field updates, source drift, LEFT JOIN nulls and viewer disclosure using real SQLite, DuckDB and PostgreSQL. MySQL authoring tests also cover known non-null output becoming nullable without changing its native type. ClickHouse/Trino metadata paths use existing result descriptions, but this increment still needs their real-engine validation; compiler-only tests do not certify them. No public release or external independent onboarding is claimed by these local checks.

## Field information on extracted routes

In 0.8.1, extracted PostgreSQL reports database type names and DuckDB reports its result types, including for empty results. PostgreSQL's DBAPI description omits general type modifiers, so this path reports base types (for example, `numeric`) rather than promising precision/length-change detection. Extracted SQLite reports `databaseType: null`: its driver does not describe result types. All three report unknown nullability as `null`.

Saved dataset validation still checks output names and known types before accepting an update. A successful check cannot prove compatibility for metadata the driver does not expose. Verify downstream metrics when changing SQLite expressions or PostgreSQL precision/length constraints.

The extracted execution path uses read-only PostgreSQL transactions, SQLite query-only connections and read-only DuckDB files, plus the existing process timeout, cancellation and response budget. Continue to use source-side read-only credentials; these controls do not grant tenant isolation on their own. Put identity predicates inside SQL before joins, aggregation or windows when those operations must remain tenant-scoped.
