# Database connectors

Flashboard targets systems capable of OLAP workloads across embedded engines, databases, distributed SQL gateways and cloud warehouses. PostgreSQL is one adapter, not the product boundary. Reuse maintained open-source clients and preserve their licenses; do not copy an unrelated product's licensed enterprise implementation.

Run `flashboard connectors` or admin `GET /api/connectors` to discover adapters actually registered in the running server. A URI scheme selects the adapter; unsupported schemes produce UNSUPPORTED_CONNECTOR without returning the URI. `FLASHBOARD_CONNECTION_STRING` is the generic CLI connect environment variable; PG_CONNECTION_STRING remains a backward-compatible fallback. Credentials and filesystem paths are encrypted in metadata and omitted from connection responses.

| Adapter    | Connection URI                           | Evidence and boundaries                                                                                                                                                                |
| ---------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | postgres:// or postgresql://             | Real PostgreSQL tests: catalog, aggregates, time grouping, scoped embedding, filters, export. Uses pg. Other PostgreSQL-wire products are not yet certified.                           |
| DuckDB     | duckdb:///absolute/path/analytics.duckdb | Real file-backed DuckDB tests: catalog, aggregates, time grouping, scoped embedding, filters, injection values, bounded results and export. Uses the official @duckdb/node-api driver. |

DuckDB opens an existing file on the **server filesystem**, read-only, with external access and extension auto-install/load disabled. This adapter does not expose Parquet/CSV URLs, arbitrary SQL, extension configuration or remote MotherDuck connections. Concurrent access to files owned by external writers follows DuckDB's own file-lock rules; use stable read-only snapshots when needed. Each operation closes its connection and instance. Limits: two engine threads, 256 MB engine memory per operation, a five-second interruption timer after connection establishment, and the common 1,000-row query limit. These are resource controls, not an isolated process sandbox. JSON-safe driver conversion preserves decimal and large integer values as strings; timestamp buckets use UTC and the driver's timestamp string representation.

The PostgreSQL and DuckDB adapters share the structured query builder but use explicit dialect branches for timestamp bucketing. A new engine must supply its own dialect/parameter semantics; do not run PostgreSQL SQL against another engine based only on wire-protocol resemblance.

## Register an adapter

Server integrations can call `createServer(config, {adapters: [{id, schemes, executor}]})`. Each executor implements DataExecutor from apps/server/src/data/executor.ts: connection validation, query validation, connectivity test, catalog and execution. Schemes and adapter IDs must be unique. Built-in adapters remain available. The older `{executor}` override remains for single-executor integrations and cannot be combined with adapters. Its discovery result uses id custom and no advertised schemes.

Adapters are trusted server code installed by the operator. HTTP requests cannot upload code, load modules or select npm packages. Each adapter must bind values, allowlist and quote identifiers, AND signed row restrictions, enforce read-only access, bound execution/resources and return normalized JSON-safe QueryResult values. Validation must be synchronous and side-effect-free; network operations belong to test/catalog/execute. Database exceptions are redacted by the HTTP boundary. Backend selection applies to both authoring-time validation and execution.

## Coverage work still required

Planned families include MySQL/MariaDB and MySQL-wire analytic systems (Doris, StarRocks, TiDB), ClickHouse, Trino/Presto and lakehouse gateways, SQLite-compatible engines, SQL Server, Snowflake, BigQuery, Databricks, Redshift and other analytic systems. These entries are **not implemented or certified support**. Reuse official or maintained open-source drivers, then verify authentication/TLS, catalog permissions, identifier rules, parameter types, timestamp/decimal/null semantics, cancellation, tenant restrictions and the full embedded-dashboard path against the actual engine. Protocol reuse can reduce transport work but does not establish semantic compatibility.

Upstream driver references: [DuckDB Node client](https://duckdb.org/docs/stable/clients/node_neo/overview), [node-postgres](https://node-postgres.com/). Dependency licenses stay in their distributed packages; the npm lockfile pins the resolved versions.
