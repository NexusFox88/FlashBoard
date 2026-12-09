# Database connectors

Flashboard targets systems capable of OLAP workloads across embedded engines, databases, distributed SQL gateways and cloud warehouses. PostgreSQL is one adapter, not the product boundary. Reuse maintained open-source clients and preserve their licenses; do not copy an unrelated product's licensed enterprise implementation.

Run `flashboard connectors` or admin `GET /api/connectors` to discover adapters actually registered in the running server. A URI scheme selects the adapter; unsupported schemes produce UNSUPPORTED_CONNECTOR without returning the URI. `FLASHBOARD_CONNECTION_STRING` is the generic CLI connect environment variable; PG_CONNECTION_STRING remains a backward-compatible fallback. Credentials and filesystem paths are encrypted in metadata and omitted from connection responses.

| Adapter    | Connection URI                                    | Evidence and boundaries                                                                                                                                                                |
| ---------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | postgres:// or postgresql://                      | Real PostgreSQL tests: catalog, aggregates, time grouping, scoped embedding, filters, export. Uses pg. Other PostgreSQL-wire products are not yet certified.                           |
| MySQL      | mysql://                                          | mysql2 adapter with actual MySQL integration tests; Other wire-compatible products require separate adapters and tests.                                                                |
| MariaDB    | mariadb://                                        | mysql2 transport with MariaDB-specific statement limits; real MariaDB 11.4 integration and installed CLI workflow passed in CI.                                                        |
| TiDB       | tidb://                                           | mysql2 transport; real TiDB 8.5.3 SQL engine with unistore and installed CLI verified. SELECT-only grants required; distributed TiKV/TiFlash not certified.                            |
| ClickHouse | clickhouses:// (TLS) or clickhouse:// (plaintext) | Official @clickhouse/client adapter, real ClickHouse 26.9.50.8 integration tests. Cloud and older versions not separately certified.                                                   |
| Trino      | trino:// or trinos://                             | Real Trino 484 memory-catalog tests and installed CLI workflow passed in CI.                                                                                                           |
| SQL Server | mssql://                                          | Real SQL Server 2022 integration and installed CLI workflow; SQL authentication, SELECT-only grants, tedious transport. See numeric and TLS boundaries below.                          |
| SQLite     | sqlite:///absolute/path/analytics.db              | File-backed native SQLite, read-only isolated-process execution; see limits below.                                                                                                     |
| DuckDB     | duckdb:///absolute/path/analytics.duckdb          | Real file-backed DuckDB tests: catalog, aggregates, time grouping, scoped embedding, filters, injection values, bounded results and export. Uses the official @duckdb/node-api driver. |

DuckDB opens an existing file on the **server filesystem**, read-only, with external access and extension auto-install/load disabled. This adapter does not expose Parquet/CSV URLs, arbitrary SQL, extension configuration or remote MotherDuck connections. Concurrent access to files owned by external writers follows DuckDB's own file-lock rules; use stable read-only snapshots when needed. Each operation closes its connection and instance. Limits: two engine threads, 256 MB engine memory per operation, a five-second interruption timer after connection establishment, and the common 1,000-row query limit. These are resource controls, not an isolated process sandbox. JSON-safe driver conversion preserves decimal and large integer values as strings; timestamp buckets use UTC and the driver's timestamp string representation.

The PostgreSQL, DuckDB, MySQL, MariaDB, TiDB, ClickHouse, Trino, SQLite and SQL Server adapters share the structured query builder and use separate SqlDialect strategies for syntax. A new engine must supply its own dialect/parameter semantics; do not run PostgreSQL SQL against another engine based only on wire-protocol resemblance.

MySQL uses mysql2 and the `mysql://user:password@host/database` URI. TLS certificate and hostname verification are enabled by default. Private certificate authorities can be supplied through Node's NODE_EXTRA_CA_CERTS deployment configuration. `?tls=disabled` explicitly selects plaintext transport; it is appropriate only within a trusted local transport. For caching_sha2_password over such a transport, provide a trusted, URL-encoded PEM `serverPublicKey` parameter; automatic network public-key retrieval stays disabled. A pinned authentication key does not encrypt query data. Arbitrary driver URL options, duplicate options and multiple statements are rejected.

The MySQL adapter discovers tables/columns in the selected database only and uses prepared values, backtick-quoted identifiers, UTC sessions, a read-only transaction, a five-second server SELECT limit and a six-second client operation deadline. Connection establishment has a separate three-second timeout. Date/time values are returned as strings, and large integers/decimals remain strings to preserve precision. DATETIME source values are interpreted as UTC; week buckets start Monday. Operators must provide a SELECT-only account; transaction mode does not replace database permissions. MAX_EXECUTION_TIME availability is required, so MariaDB and MySQL-wire analytic systems are not automatically supported by this adapter.

MySQL has been exercised locally against an isolated MySQL 9.5 instance. CI additionally runs an isolated MySQL 8.4 service. Tests cover catalog discovery, all six time grains, null dates, aggregates, row policies, filters, injection values, bounded results and CSV export. See the latest CI result before treating the declared CI matrix as passed.

## Register an adapter

Server integrations can call `createServer(config, {adapters: [{id, schemes, executor}]})`. Each executor implements DataExecutor from apps/server/src/data/executor.ts: connection validation, query validation, connectivity test, catalog and execution. Schemes and adapter IDs must be unique. Built-in adapters remain available. The older `{executor}` override remains for single-executor integrations and cannot be combined with adapters. Its discovery result uses id custom and no advertised schemes.

Adapters are trusted server code installed by the operator. HTTP requests cannot upload code, load modules or select npm packages. Each adapter must bind values, allowlist and quote identifiers, AND signed row restrictions, enforce read-only access, bound execution/resources and return normalized JSON-safe QueryResult values. Validation must be synchronous and side-effect-free; network operations belong to test/catalog/execute. Database exceptions are redacted by the HTTP boundary. Backend selection applies to both authoring-time validation and execution.

### Reuse the structured compiler

The server entry point exports `compileQuery`, `sqlDialects`, and the types `SqlDialect`, `DataExecutor` and `DataAdapter`. This is a source/server extension interface, not a separately published connector SDK. A custom executor can use an existing strategy or pass its own trusted strategy object as compileQuery's fourth argument:

```ts
import {
  compileQuery,
  sqlDialects,
  type SqlDialect,
} from "./apps/server/dist/index.js";

const namedParameters: SqlDialect = {
  ...sqlDialects.sqlite,
  parameter: (index) => `@value${index}`,
};
// Inside execute(), after resolving the dataset and its credential:
const compiled = compileQuery(
  query,
  dataset,
  authorizationFilters,
  namedParameters,
);
// Bind compiled.values through the driver's API; do not substitute them into SQL text.
```

A dialect owns identifier quoting, placeholder syntax, constant predicates, UTC time buckets, aggregate spellings, floating-point promotion, null ordering, grouping mode, source qualification, projection requirements and ORDER BY/pagination. Callbacks receive already compiled expressions and validated enum values. `page` receives limit+1 so executors can detect truncation; use compiled.limit to trim the probe. Placeholder indices are one-based. A dialect hook that adds a value must use the provided bind callback so its placeholder and the separate values array remain aligned. For anonymous placeholders, avoid repeating bound expressions in GROUP BY: use ordinal grouping when supported, or implement time expressions without repeated binds. Built-in strategies are immutable; spread one into a new object to customize it.

The shared compiler retains registered-column validation, structured query parsing, signed-filter validation, AND composition of row restrictions, metric-local CASE expressions, ratio layers, output-alias checks and bounded pagination inputs. It has no database-name branches. Adding syntax does not register a connector or advertise capabilities; the executor still owns credentials, transport binding, read-only grants, cancellation, catalog discovery, limits and result conversion. Only declare capabilities that the complete adapter supports. This interface does not make arbitrary third-party code safe to load from an HTTP request.

The custom-dialect integration test uses named parameters against real SQLite through the HTTP dashboard/embed interface, including conditional totals, ratios, signed tenant restrictions, paging, injection-like values and CSV. It proves compiler extensibility, not support for an additional database system.

## Coverage work still required

Remaining families include MySQL-wire analytic systems (Doris, StarRocks, SingleStore), Presto and independently certified lakehouse catalogs, remote SQLite-compatible services, Snowflake, BigQuery, Databricks, Redshift and other analytic systems. These entries are **not implemented or certified support**. Reuse official or maintained open-source drivers, then verify authentication/TLS, catalog permissions, identifier rules, parameter types, timestamp/decimal/null semantics, cancellation, tenant restrictions and the full embedded-dashboard path against the actual engine. Protocol reuse can reduce transport work but does not establish semantic compatibility.

Upstream driver references: [DuckDB Node client](https://duckdb.org/docs/stable/clients/node_neo/overview), [node-postgres](https://node-postgres.com/). Dependency licenses stay in their distributed packages; the npm lockfile pins the resolved versions.

## Machine-readable capabilities

Connector descriptors returned by `flashboard connectors` include `capabilities: {aggregates, timeGrains, filterOperators, maxRows}`. Existing connections can be inspected with `flashboard connections connector CONNECTION_ID`, client `getConnectionConnector(id)`, or admin `GET /api/connections/:id/connector`. This returns the registered descriptor, never the source URI, path, password or key, and performs no database query. Embed credentials cannot access either discovery endpoint.

An agent should inspect the connection's descriptor, then its catalog, before authoring a query. Capabilities describe adapter operations; source-column types and permissions still determine whether a particular query succeeds. A descriptor is not a certification of every database product sharing a wire protocol. The nine built-in adapters declare the currently implemented six aggregates, six UTC time grains, nine filter operators and maximum 1,000 rows.

Custom adapters may declare a `capabilities` object at registration. The registry validates and snapshots it. Unsupported aggregate/time/filter operations, including signed authorization filters, are rejected before database execution with 400 UNSUPPORTED_QUERY and structured details `{unsupportedAggregates,unsupportedTimeGrains,unsupportedFilters,maxRows}`. A custom adapter with a lower row limit requires an explicit query.limit at or below that limit; an omitted query limit means the service default of 1,000. No requested filter is silently dropped and no results are silently broadened.

For backward compatibility an adapter without a declaration, or the legacy single executor override, reports `capabilities: null`, meaning unknown. Agents must not infer full support from null; consult that adapter's operator contract. Its executor remains responsible for validating every operation. Capability checks complement, rather than replace, the trusted executor's security obligations.

All built-in adapters also declare `nullOrdering: true`. Agent-authored portable rankings should explicitly set `orderBy[].nulls` rather than rely on differing native defaults. Declared custom adapters lacking this flag reject explicit null placement. Real-engine tests cover both directions and placements, aggregate aliases overlapping source names, timestamp buckets and LIMIT selection. This does not standardize string collations or ties between equal values across engines.

Built-in adapters advertise `count_distinct` and `aggregateFiltering: true`. Their real-engine tests cover NULL exclusion, empty-input counts, grouping, alias/source-name overlap, sorting/limits, and tenant isolation before aggregation. Aggregate predicates refer to metric aliases and use the same supported filter operators; an adapter without aggregateFiltering rejects them rather than treating them as source filters.

## ClickHouse

Uses the official Apache-2.0 [ClickHouse Node client](https://clickhouse.com/docs/integrations/javascript), pinned to 1.25.0. Use `clickhouses://user:password@host:8443/database` for HTTPS with normal certificate/hostname verification. `clickhouse://user:password@host:8123/database` explicitly selects unencrypted HTTP. Percent-encode credential components. The database path is required; URL query parameters and fragments are rejected, so connection strings cannot override safety settings. Private CAs can use Node's deployment-level NODE_EXTRA_CA_CERTS. Custom reverse-proxy paths and client-certificate authentication are not implemented.

Catalog discovery is limited to the selected database's `system.columns` entries. Provide an account granted SELECT only on intended reporting tables, with permission to apply per-query resource settings (for example a readonly=2 profile). The adapter sets readonly=2 (read-only queries, configurable settings), a five-second server execution limit, six-second request/abort deadline, two threads, 256 MB memory, and a 16 MB result ceiling. The common query limit remains 1,000 rows plus one truncation probe. Catalog responses are capped at 10,000 rows and fail rather than silently return a partial catalog. These limits do not replace database grants; restrictive server profiles may reject requested settings. Client abort is not proof of immediate server cancellation; the server timeout also applies.

Values use typed server query parameters, with quoted/qualified registered identifiers. Integers, floats, booleans and strings retain their parameter types; invalid source-type comparisons are database errors rather than guessed conversions. Six UTC bucket grains produce DateTime64(3) strings; weeks start Monday. Exact distinct counts use uniqExact, while sum/avg/min/max use OrNull to preserve empty-input SQL null semantics. An outer projection prevents source/output alias collisions during aggregate filtering and sorting. UInt64/Int64 and Decimal results remain strings, including values beyond JavaScript's safe numeric precision. Local and CI tests use isolated ClickHouse 26.9.50.8; Cloud deployments, other releases, distributed-table topologies and every native complex type are not certified by this test.

## Trino

Use `trino://reader@coordinator:8080/catalog` for explicit plaintext without password, or `trinos://reader:password@coordinator:8443/catalog` for HTTPS/basic authentication. Passwords require TLS. The catalog path and user are required; options, fragments and reverse-proxy paths are not supported. Normal Node TLS certificate/hostname checks apply; use deployment-level NODE_EXTRA_CA_CERTS for private authorities. OAuth, Kerberos, client certificates and extra credentials are not implemented. The plaintext fixture trusts its isolated network and is not an authentication deployment example.

The adapter implements the official [coordinator HTTP protocol](https://trino.io/docs/current/develop/client-protocol.html) and uses MIT-licensed lossless-json 4.3.4. The official trino-client 0.2.9 was evaluated but does not expose the transport controls required here. The adapter accepts only same-origin `/v1/statement/` continuations, rejects redirects, retries 429/502/503/504 within its deadline, and sends DELETE to the last trusted continuation after a failure. Object-storage spooling is not requested. A coordinator behind a proxy must return its externally accessible same-origin URLs.

Provide an identity with SELECT-only access to reporting tables. The application emits generated SELECTs and `EXECUTE IMMEDIATE ... USING` scalar parameters; it exposes no raw SQL endpoint. Quoted SQL text and scalar USING expressions are encoded separately, and signed row restrictions remain part of the inner SELECT. Database access control remains required. The adapter requests a ten-second server runtime/execution cap, uses a fifteen-second client deadline, and caps cumulative response bytes at 16 MiB, pages at 1,000 and rows at 10,000. Cancellation is best effort with a one-second cleanup deadline; server limits remain the fallback. Catalog overflow fails instead of returning a partial catalog. Query output is capped at 1,000 rows plus one truncation probe.

Catalog discovery covers information_schema.columns in the selected catalog. Timestamp buckets cast into a UTC timestamp-with-time-zone; naive timestamps are interpreted in the UTC session and weeks start Monday. SQL parameters use Trino types, with no implicit cross-engine type coercion promised. Unsafe integers and decimal/floating JSON numbers are kept as their exact textual values; safe integer JSON numbers stay numbers. Complex native types are not separately certified.

The isolated Trino 484 CI fixture uses a memory catalog with synthetic data and a read-only fixture identity. Integration tests cover catalog discovery, six time grains, null ordering, aggregate filters, tenant isolation, injected values, numeric precision, truncation and CSV. Installed CLI tests use the same public connection/dataset/dashboard/embed workflow. [CI run 48138513997](https://github.com/NexusFox88/FlashBoard/actions/runs/48138513997) passed this coverage at commit b7e63ec. Connecting to a Trino coordinator does **not** certify Presto, every Trino catalog (Iceberg/Hive/Delta/etc.), cloud gateways, TLS deployments or distributed cluster topologies.

## Failure classification

Adapters feed the closed database failure vocabulary described in CONTRACT.md. Exact mappings are based on the [PostgreSQL SQLSTATE reference](https://www.postgresql.org/docs/current/errcodes-appendix.html), [MySQL server error symbols](https://dev.mysql.com/doc/mysql-errors/8.4/en/server-error-reference.html), [ClickHouse error codes](https://github.com/ClickHouse/ClickHouse/blob/v26.9.50.8-stable/src/Common/ErrorCodes.cpp) and [Trino standard error names](https://github.com/trinodb/trino/blob/484/core/trino-spi/src/main/java/io/trino/spi/StandardErrorCode.java). Unrecognized errors remain redacted unknown failures. No driver message is classified or exposed. Tests cover real missing-relation errors across PostgreSQL, MySQL, ClickHouse and Trino, safe diagnostics through an embedded client, and a real invalid-type query through the independently installed CLI.

## SQLite

Use `sqlite:///absolute/path/analytics.db` for an existing regular file on the server filesystem. This adapter uses MIT-licensed [better-sqlite3](https://github.com/WiseLibs/better-sqlite3), pinned to 13.2.0. It opens the database read-only with fileMustExist, query_only and trusted_schema=OFF. It never calls loadExtension, accepts no URI options/remote hosts and does not attach additional databases. Catalog discovery exposes main-schema tables/views (excluding SQLite internal tables and hidden virtual columns). Catalog overflow fails instead of returning partial results. An unavailable referenced view can make catalog discovery fail rather than be silently omitted.

Each operation runs in a disposable child process so synchronous native execution cannot block the HTTP event loop. The parent imposes a six-second deadline, kills an overrun and waits for process exit before returning; the connection closes before normal process completion. SQLite lock waiting is capped at three seconds. Results/catalogs are capped at 10,000 rows and 16 MiB of serialized row data; normal query output remains limited to 1,000 rows plus a truncation probe. The child V8 heap is limited to 128 MiB. These are execution controls, not a hard native-memory/process security sandbox: SQLite may allocate native memory or materialize a single large value before the output limit is checked. Use operator-controlled reporting files and OS-level resource constraints for untrusted workloads. File permissions and SQLite's WAL/locking rules still apply; stable snapshots are recommended for independently written files.

All six aggregates, nine filter operators, six time grains, null ordering and aggregate filters use the shared structured interface. Time buckets use SQLite date functions with ISO date/time text and UTC offset normalization; weeks start Monday. Invalid date values can yield NULL according to SQLite semantics. Unix-epoch numeric timestamps are not automatically inferred. SQLite dynamic typing/affinity applies: REAL and numeric-affinity decimals are approximate; this adapter does not invent exact decimal semantics. Integer values outside JavaScript's safe range remain decimal strings; exact decimal text remains text, non-finite numeric results become strings rather than silently turning into JSON null, and BLOBs return Base64 strings. Column type metadata is the declared SQLite type (ANY if absent), not an enforced schema guarantee.

Local integration tests use actual file-backed SQLite, including the common BI/authorization suite, six date grains, exact integer/text transport, write rejection, missing-file refusal, row/byte limits and actual termination of a long native recursive query while the API event loop remains responsive. Installed CLI and Linux container checks exercise the native dependency and child-process path. Remote libSQL/Turso, encrypted databases, extension-dependent views and every file/WAL topology are not certified by these tests.

## MariaDB

MariaDB has a distinct `mariadb://user:password@host/database` route using mysql2. It shares the tested MySQL SQL subset (backtick identifiers, prepared parameters and date expressions) but configures MariaDB's `max_statement_time = 5` seconds instead of MySQL's MAX_EXECUTION_TIME. The client deadline remains six seconds, connection timeout three seconds, with UTC sessions and read-only transactions. See [MariaDB statement limits](https://mariadb.com/docs/server/ha-and-performance/optimization-and-tuning/query-optimizations/aborting-statements). Provide a SELECT-only database account; read-only mode does not replace grants.

TLS verification is on by default, with the same explicit `tls=disabled` option for trusted local transport as MySQL. Unknown/duplicate URI options are rejected. Integer and decimal results remain strings when required for precision. The standard connection/catalog/dataset/query/dashboard/embed interfaces apply unchanged; inspect `flashboard connectors` for capabilities.

The CI fixture uses a separate MariaDB 11.4 service and runs the common BI, tenant-policy, injection, exclusion, time-bucket and CSV suite plus exact BIGINT/DECIMAL transport, SELECT-only grant enforcement, timeout/recovery and safe missing-source diagnostics. The installed CLI workflow is also exercised. Check docs/STATUS.json for the last completed run before treating these checks as passed. Other MariaDB versions, ColumnStore, distributed clusters and MySQL-wire analytic products are not certified by this fixture.

## PostgreSQL / MySQL / MariaDB result budgets

These adapters receive SELECT/catalog rows incrementally instead of asking the driver to accumulate the whole result. Per operation they retain at most 10,000 decoded rows and 16 MiB of serialized UTF-8 row/column-name data. Catalog discovery is subject to the same limits and fails instead of returning an incomplete catalog. Normal structured queries still have the lower 1,000-row API limit plus one probe row; the probe counts toward the byte budget.

Exceeding a budget closes the connection and returns `DATABASE_ERROR` with `reason: resource_limit`; partial rows are not returned. PostgreSQL now uses a six-second operation deadline after connection establishment, alongside the five-second server statement limit. MySQL/MariaDB retain the equivalent existing operation deadline and their own server statement settings. A later request gets a fresh connection.

These are retained-result bounds, **not a hard process-memory sandbox**: drivers decode an incoming row before the application can measure it, JSON measurement allocates a temporary string, and protocol/native buffers consume additional memory. Use database column/view design and deployment memory controls for unusually large single cells. Other adapters keep their separately documented limits.

## Pagination capability

Built-in adapters advertise `pagination: true`. Structured offset pagination is compiled per dialect, including Trino's OFFSET-before-LIMIT syntax. Custom adapters with declared capabilities must opt in before positive offsets are accepted. Pagination never changes signed row restrictions. It has no cross-request snapshot guarantee; use a unique ordering tuple, and prefer narrower filters when offsets become expensive. See CONTRACT.md for page limits and the agent/SDK interfaces.

## Ratio metric capability

Built-in adapters advertise ratioMetrics. Base aggregation and its tenant/row filters run before ratio calculation. Division promotes operands to an approximate numeric type per dialect and guards zero with NULLIF; scale is validated and bounded. Source/output alias collisions are resolved through an aggregate subquery, and ratio predicates run in a subsequent query layer. Original base metric values keep the driver's existing numeric transport semantics. Custom adapters with declared capabilities must opt in. See CONTRACT.md for the structured ratios input and precision limits.

## SQL Server

The `mssql://user:password@host:1433/database` adapter uses MIT-licensed [tedious 20.4.3](https://github.com/tediousjs/tedious). SQL authentication and SQL Server 2022+ are the initial target. Encryption and certificate verification are enabled by default; `tls=trust` explicitly allows an unverified server certificate for isolated environments. Unknown/duplicate options are rejected. Use deployment-level NODE_EXTRA_CA_CERTS for private authorities. Integrated authentication, Azure AD and older SQL Server versions are not implemented or certified.

Use a SELECT-only database principal. SQL Server has no equivalent of PostgreSQL's read-only transaction setting: the adapter generates only SELECT statements, and database grants enforce read-only access. Connections are isolated per operation, with a three-second connection timeout, five-second driver request timeout and nine-second total deadline. Cancellation closes the connection; no partial result is returned.

Parameters use the TDS binding interface. Pagination uses OFFSET/FETCH; UTC time grouping uses SQL Server 2022 DATETRUNC (iso_week for Monday weeks). AVG explicitly promotes to FLOAT to avoid SQL Server's truncating integer average, so averages and ratios are approximate. SUM/MIN/MAX and raw DECIMAL/BIGINT results retain exact JSON numeric lexemes as strings when not safe integers. Native aggregate overflow still returns a redacted database error.

Results use [FOR JSON AUTO](https://learn.microsoft.com/en-us/sql/relational-databases/json/format-json-output-automatically-with-auto-mode-sql-server), preserving dotted aliases as literal keys and including nulls. The adapter reads JSON chunks directly from tedious, checks a 16 MiB UTF-8 budget before concatenation, then parses with lossless-json. Catalogs additionally have a 10,000-row limit; queries retain the common 1,000-row limit plus probe. This is not a total process-memory limit: parsing, decoded objects and protocol buffers also allocate memory. Binary values use SQL Server's base64 JSON representation; specialized unsupported SQL types may fail rather than silently stringify.

[CI run 48164582392](https://github.com/NexusFox88/FlashBoard/actions/runs/48164582392) at f6b8382 passed the SQL Server 2022 isolated fixture. It exercises standard BI, scoped dashboard queries/export, installed CLI workflow, exact values, special column names, missing sources, oversized responses, SELECT-only grants and cancellation/recovery. All 88 tests passed with no skips, along with 24 independent distribution groups and 10 container groups. This does not certify Synapse, Fabric, Azure authentication or every SQL Server-compatible endpoint.

## Coverage expansion

The product target is the broad range of systems used for OLAP workloads. A shared wire protocol is a starting point for adapter reuse, not evidence of interchangeable SQL or security semantics. Future coverage is tracked separately from the verified adapters above:

| Family                        | Candidate systems                             | Integration approach and verification needed                                                                                                                                                 |
| ----------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL wire               | Redshift, Greenplum, TimescaleDB, CockroachDB | Reuse pg transport; check catalog differences, time expressions, aggregate types, resource controls and transactions against each real engine.                                               |
| MySQL wire                    | Doris, StarRocks, SingleStore                 | Reuse mysql2; implement each system's query timeout, TLS and read-only/grant behavior, then run the common BI and scoped-embedding suite.                                                    |
| Distributed SQL gateways      | Presto, Spark SQL, Databricks SQL             | Reuse maintained HTTP/JDBC/Thrift clients where appropriate; account for authentication, query handles, cancellation and result pagination. Trino coverage does not certify these endpoints. |
| Cloud warehouses              | BigQuery, Snowflake                           | Use official maintained SDKs; model job lifecycle, credentials, polling/cancellation, billed execution limits and exact nested/numeric result types explicitly.                              |
| Analytic HTTP systems         | Druid, Pinot, Elasticsearch, OpenSearch       | Evaluate SQL endpoints and native query APIs; declare actual capabilities instead of emulating unsupported operations silently.                                                              |
| Other relational engines      | Oracle, Db2                                   | Reuse maintained drivers; isolate native deployment requirements, dialect, catalog and numeric/temporal conversion behind the executor boundary.                                             |
| File/object-storage analytics | Parquet, Arrow, Iceberg, Delta                | Prefer an explicitly configured query engine or gateway; do not enable arbitrary external file/network access in the current file-only DuckDB/SQLite adapters.                               |

Each adapter must pass discovery, explicit dataset registration, structured query, persisted dashboard, signed tenant restriction, interactive filters, export and installed CLI checks before being described as supported. Authentication modes, versions, deployment topology and special data types need their own coverage statements. Keep driver licenses/notices with distributed dependencies. A future connector process or gateway must preserve the same authorization and bounded-execution contract; it must not turn agent-supplied SQL or executable plugins into trusted server code.

## Boolean expression capability

Built-in adapters declare filterExpressions. Custom adapters with declared capabilities must opt in before query.where, metric.where or query.aggregateWhere are accepted. Every nested leaf operator is checked against filterOperators. Metric and aggregate-output expressions additionally require conditionalAggregates and aggregateFiltering respectively. The shared compiler builds fully parenthesized all/any groups and retains separate signed/viewer AND restrictions. An adapter using its own compiler must preserve the same scopes; ignoring expressions is not a valid implementation. See CONTRACT.md for bounded shapes and NULL behavior.

## TiDB

The distinct `tidb://user:password@host:4000/database` adapter reuses mysql2 and the MySQL SQL strategy, with UTC sessions, prepared scalar parameters, five-second server SELECT limits, six-second client operation deadlines and three-second connection timeout. TLS certificate and hostname verification are on by default; use `?tls=disabled` only for an explicitly unencrypted service. BIGINT/DECIMAL values remain strings. The same streamed row/byte budgets apply.

TiDB parses READ ONLY transactions but does not enforce their write restriction. This adapter therefore does not claim transaction-level write protection: operators must supply a SELECT-only account. The executor generates only structured SELECT statements; no raw SQL endpoint is added. See [TiDB transactions](https://docs.pingcap.com/tidb/stable/sql-statement-start-transaction/) and [query timeouts](https://docs.pingcap.com/tidb/stable/dev-guide-timeouts-in-tidb/).

The new CI fixture targets TiDB v8.5.3 with the real SQL engine and local unistore storage. It exercises common BI/filter/authorization behavior, exact numerics, denied writes, deadlines/recovery, result budgets, diagnostics and the installed CLI workflow. All checks passed in [CI run 48176246638](https://github.com/NexusFox88/FlashBoard/actions/runs/48176246638) at b0028f9: 102 tests with no failures/skips, 27 independent distribution groups and 10 container groups. This fixture does not certify distributed TiKV/TiFlash execution, cluster availability/performance, TiDB Cloud authentication or other releases.

## Literal substring matching

The shared contains predicate uses strpos for PostgreSQL/DuckDB/Trino, instr for SQLite, position for ClickHouse, binary LOCATE operands for MySQL/MariaDB/TiDB, and CHARINDEX with Latin1_General_100_BIN2 for SQL Server. The SQL Server comparison explicitly overrides database collation; MySQL-compatible adapters compare binary strings to avoid default case-insensitive collations. All operands remain registered identifiers and bound values. See [MySQL binary comparisons](https://dev.mysql.com/doc/refman/8.0/en/case-sensitivity.html), [SQL Server CHARINDEX](https://learn.microsoft.com/sql/t-sql/functions/charindex-transact-sql), and [ClickHouse string search](https://clickhouse.com/docs/sql-reference/functions/string-search-functions).

This is literal variable-length text matching, without wildcard syntax, Unicode normalization or case folding. Queries may scan substantial source data; the existing runtime/result budgets remain in force. Arbitrary user SQL and engine-specific search configuration are not exposed. Shared real-engine tests exercise case distinction, punctuation, empty strings, NULL aggregate results, scoped interactive queries, metric conditions and CSV. All nine engines passed this contract in [run 48181259903](https://github.com/NexusFox88/FlashBoard/actions/runs/48181259903). Empty needles explicitly compile to IS NOT NULL because native empty-search behavior differs. Actual run evidence is tracked in STATUS.json; a successful protocol connection alone is not search certification.

## Registered join capability

The built-in adapters declare joins; registered custom adapters must opt in, even if they previously returned unknown capabilities. Definitions are registered at the dataset boundary, with bounded root-to-table equijoins and explicit exposed aliases. Catalog checks include physical ON keys. The common compiler resolves all query and authorization fields through the same mapping and projects results as one flat relation. ClickHouse requests join_use_nulls=1 and join_default_strictness=ALL to preserve SQL NULL and fanout semantics; SQL Server JSON transport operates on the derived flat projection. See CONTRACT.md for scope, tenant-key responsibility and update/session behavior, and TESTING.md for real-engine evidence. Joining through Trino still certifies only the tested catalog/topology, not every federated source.

## StarRocks development verification

The StarRocks adapter is under verification on the feature branch; it is not yet part of the verified engine list above. It reuses mysql2 prepared-statement transport with the distinct `starrocks://` scheme (default port 9030), an independent date_trunc/instr/ordering dialect, UTC session settings, a five-second query timeout, six-second client deadline and 256 MiB query memory limit. SELECT-only grants are mandatory; MySQL-compatible read-only session variables are not a write boundary. TLS verification remains on unless the operator explicitly chooses tls=disabled.

A dedicated Linux CI job runs `starrocks/allin1-ubuntu:3.5.21`, with a synthetic local FE/BE and read-only account. It exercises the common structured BI/scoped embedding suite, exact numeric values, result bounds, denied writes, deadline/recovery and separately installed CLI authoring. This job is separate from the existing nine-engine suite to avoid competing for runner memory. Its actual outcome must be recorded before claiming support; internal-catalog single-node tests do not certify external catalogs, cloud authentication or distributed performance.

Primary references: [prepared statements](https://docs.starrocks.io/docs/sql-reference/sql-statements/prepared_statement/), [session variables](https://docs.starrocks.io/docs/sql-reference/System_variable/), [container setup](https://docs.starrocks.io/docs/quick_start/shared-nothing/) and [privileges](https://docs.starrocks.io/docs/sql-reference/sql-statements/account-management/GRANT/).
