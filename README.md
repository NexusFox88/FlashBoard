# Flashboard

**Developer preview · 0.1.0.** Multi-database embedded analytics for user-owned coding agents. This is not yet a production-ready multi-user control plane; see [readiness and limitations](docs/PRODUCT_READINESS.md).

An open-source, agent-facing embedded BI starter. Connect a supported data source, inspect its catalog, register explicit datasets, and let your coding agent create a JSON dashboard through the API or CLI. Preview interactive React charts, filter results, inspect chart data, and embed the dashboard with short-lived scoped credentials. Datasets can register bounded same-connection LEFT/INNER joins; see [the join contract](docs/CONTRACT.md#registered-joins) for field mapping, tenant keys and lifecycle behavior.

The Flashboard service, agent interfaces and renderer are independently authored. The optional database connector package reuses locally extracted Apache-2.0 engine specifications with their notices preserved. It focuses on the database → agent API → saved dashboard → embedded UI workflow. It does not include a hosted LLM, autonomous agent runner, or MCP server.

## Standard integration

Start with [GETTING_STARTED.md](docs/GETTING_STARTED.md) for independent instance setup, release-archive installation, Claude/Codex instructions and a generated iframe host. `flashboard init <new-directory>` now creates a real starter instead of printing setup hints. See [product readiness](docs/PRODUCT_READINESS.md) for release scope and remaining work.

## Quick start

Requires Node 22+, Python 3 and a C++ build toolchain (Xcode Command Line Tools on macOS; `python3 make g++` on Debian/Ubuntu) for the native SQLite dependency, and a supported database (PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, DuckDB, ClickHouse, Trino, SQLite or SQL Server 2022). Run `npm ci`, `npm run build`, `npm run setup`, then `npm start`. Setup creates independent secrets in .env and refuses to overwrite existing configuration. The compiled API, studio and embed renderer are served together at `http://localhost:4170`. See [deployment instructions](docs/DEPLOYMENT.md) for public origins and persistent data.

The [agent guide](docs/AGENT.md) includes exact setup commands, a synthetic SQL fixture, catalog discovery, query and dashboard creation, and backend-minted iframe/React examples. Start there for the complete working flow. The [API contract](docs/CONTRACT.md) documents request and response shapes.

```sh
npm run --silent cli -- help
npm run --silent cli -- health
# With ADMIN_TOKEN and PG_CONNECTION_STRING configured and examples/sales.sql applied:
npx tsx examples/create-sales-dashboard.ts
```

The client exposes typed composable operations through `createClient({ baseUrl, token })`. The CLI accepts JSON files or stdin (`-`), writes JSON to stdout, and reports structured errors on stderr with a nonzero exit status. The UI supports exposed dashboard filters, multi-series grouped bars and lines, table/metric charts, data details and scoped CSV export. Bar/line definitions can use `series: [{field, label?, color?}]` with up to eight query-output fields and an explicit x; omit y when using series. See the [chart contract](docs/CONTRACT.md#multi-series-charts) and [embedded comparison screenshot](docs/multi-series-dashboard.png).

For a source-built container, generate secrets once with `node scripts/setup.mjs`, then run `docker compose up --build -d`. The stack contains Flashboard only; connect an existing supported database. See [container deployment and persistence](docs/DEPLOYMENT.md#container-deployment). No public container registry image is currently published.

## Independent connector deployment

For the source-reused connector path, use the Compose overlay after generating `.env`:

```sh
node scripts/setup.mjs
# Base profile: PostgreSQL, SQLite and DuckDB drivers.
docker compose -f compose.yaml -f compose.connectors.yaml up --build -d
# Alternatively, include the standalone Trino driver:
FLASHBOARD_CONNECTOR_PROFILE=trino UPSTREAM_SCHEMAS='["default"]' \
  docker compose -f compose.yaml -f compose.connectors.yaml up --build -d
```

These images install local connector code and locked driver dependencies, without Superset. `base` and `trino` select driver installation; URI schemes select the backend per connection. The Trino profile includes the base drivers. Use `flashboard connectors` to discover the installed routes, and [deployment instructions](docs/DEPLOYMENT.md#independent-connector-compose) for schema selection and upgrades. Copying an engine specification does not install its driver or certify every operation. The existing plain Compose/default image keeps the native adapters for compatibility.

## Packages

- `@flashboard/schema`: shared strict JSON schemas and TypeScript types.
- `@flashboard/client`: typed HTTP operations and structured `ApiError`.
- `@flashboard/react`: dashboard rendering and scoped embedding.
- `packages/cli`: composable JSON commands for coding agents.
- `apps/server`: admin API, registered database adapters, local encrypted connection persistence, and scoped embed tokens.
- `apps/playground`: connection/catalog/dataset setup, dashboard editor, preview, and embed entry point.

## Verification and deployment

Run `npm run typecheck`, `npm run build`, and `npm test`. Integration tests use isolated PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino and SQL Server services plus temporary DuckDB and SQLite files; see [testing instructions](docs/TESTING.md). StarRocks 3.5.21 and Doris 3.0.8 run in separate CI jobs; use `TEST_STARROCKS_URL=... npx tsx --test tests/connectors/starrocks.test.ts` against its isolated fixture. Doris uses `TEST_DORIS_URL=... npx tsx --test tests/connectors/doris.test.ts`. No real customer credentials or data are needed.

This is an initial implementation with local persisted state and a shared admin credential, not a complete production BI control plane. Deploy with HTTPS, narrow database grants, private server secrets, application authentication, backups, rate limiting, and monitoring. Mint embed tokens only in your backend; derive row restrictions from the authenticated user's permissions. Tokens expire and dashboard updates invalidate existing sessions; there is no dedicated per-token revocation API. See the [operational limits](docs/AGENT.md#boundaries-and-operations) before deployment.

`npm run build` emits JavaScript and TypeScript declarations for schema, client, React and CLI packages. Packages can be packed locally with `npm pack --workspace @flashboard/client` (pack schema too) and installed into a consuming project; no registry publication is claimed. The separate Codex end-to-end run below additionally validates actual agent use of these interfaces.

## Agent workflow verification

An independent local Codex CLI session authored a dashboard through the public client and generated an iframe host. Browser verification covered filtering, row restrictions and session refresh using a real PostgreSQL instance with synthetic data. Use the generic CLI starter for your own integration; personal test configuration is not distributed. See [testing instructions](docs/TESTING.md) for reproducible checks.

Database support is adapter-based and is not limited to PostgreSQL. PostgreSQL, DuckDB, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino, SQLite and SQL Server 2022 have real integration tests; see [connector coverage and extension contract](docs/CONNECTORS.md) and run `flashboard connectors` to inspect a running service. Other OLAP systems are planned, not yet claimed as supported.
