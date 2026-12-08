# Architecture and trust boundaries

Flashboard is a structured-query service and embedded renderer. User-owned coding agents interact through the same JSON CLI and typed HTTP client as ordinary applications. No model SDK or agent lifecycle is required by the server.

## Data execution boundary

`apps/server/src/data/executor.ts` defines DataExecutor: validateConnection, validateQuery, test, catalog, execute. The API takes an optional trusted executor with `createServer(config, {executor})`. The default RoutingExecutor chooses a registered adapter by URI scheme. Each adapter owns its database connections, read-only execution, timeouts, catalog discovery, SQL dialect and result mapping. SQL compilation lives in structured-query.ts with explicit PostgreSQL/DuckDB/MySQL/ClickHouse/Trino/SQLite dialect handling; postgres-query.ts is a compatibility re-export. The HTTP layer owns persisted datasets/dashboards, authentication, embed claims, credential encryption, request validation and operation concurrency limits.

The server passes authorized row filters separately from the saved query. It rejects user filters on non-exposed fields before calling the executor. An executor MUST validate dataset identifiers, bind values, AND all supplied restrictions, enforce read-only execution, bound query runtime and results, and clean up resources. This is trusted server code, not an untrusted plugin sandbox. A faulty adapter can violate authorization. Raw adapter exceptions are converted into a generic error, preventing connection information from being returned to clients.

PostgreSQL, DuckDB, MySQL, MariaDB, ClickHouse, Trino and SQLite adapters are implemented and tested against their real engines. URI-scheme routing selects an adapter per connection; deployments can register additional trusted adapters. See CONNECTORS.md. The injected adapter test proves the HTTP workflow can operate without PostgreSQL-specific URLs or driver objects and that signed restrictions cross the interface. It does not prove any unimplemented database adapter is safe. Credentials remain encrypted at rest; a trusted adapter receives a decrypted credential only while serving an operation.

## Rendering and authoring boundary

Schema → client → CLI/React is the public dependency direction. The renderer consumes a saved dashboard and query results; it has no database credentials and does not generate SQL. A coding agent authors declarative dashboard definitions and uses structured errors to repair them. The API never executes agent-generated application code.

The host application authenticates its user and signs a short-lived embed session through its backend. The iframe gets only a scoped URL. Token Origin validation applies to the renderer document. An optional deployment-wide EMBED_PARENT_ORIGINS policy separately restricts browser framing of built embed pages; the studio always denies framing. For same-origin, same-path iframe renewal, the host assigns the refreshed scoped URL to the existing iframe. The renderer consumes hashchange tokens and removes them from its visible address immediately. It validates the new token through the ordinary read endpoint before adopting the new client, keeps filters/panel state for the same dashboard, and never displays late query results from earlier credentials. This adds no postMessage channel or new token acceptance authority.

## Verification and remaining gaps

Tests cover an injected data executor, PostgreSQL compiler semantics, real PostgreSQL integration, and packed-package installation into a separate project. CI declares these same checks with a dedicated read-only PostgreSQL role. Remote GitHub Actions has passed the developer-preview build, tests and package-distribution workflow; see docs/TESTING.md for verification scope.

Basic BI currently includes aggregations, dimensions, UTC date/time grouping, filters, sorting, bounded detail results, bar/line/metric/table rendering saved dashboards and bounded scoped CSV export through the client/CLI. Still missing or limited: joins and semantic relationships, configurable reporting timezones, richer chart configuration, dashboard layout controls, production multi-user administration. These remain explicit product gaps, not completed work. See PRODUCT_READINESS.md for deployment and operational requirements.

Metadata persistence is isolated in `apps/server/src/metadata-store.ts`. The HTTP server owns request draining; the store owns directory leasing, metadata loading, serialized copy-on-write updates and write-error state. Atomic rename is the in-memory visibility boundary. A subsequent directory-sync failure disables further writes to prevent stale-state overwrite, while retaining the replacement state for reads. Store closure rejects queued/new mutations and releases ownership after the active operation finishes.

Credential AES-256-GCM encoding is shared by the server and offline maintenance through credential-crypto.ts. The rotation command takes source-directory ownership, authenticates every saved credential and writes re-encrypted metadata into a new private directory. It does not call any data adapter or change dashboard revisions. Operators switch the directory/key pair together; the untouched source supports rollback before accepting writes in the new instance.
