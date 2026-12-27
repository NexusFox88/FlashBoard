# Changelog

## 0.8.1 — Add analytics to an existing app

Preview, apply and undo an integration in a Next.js App Router or Vite React project with an npm lock. Run the five-order sample locally or connect a verified login. Cancel stale dashboard and analytics catalog reads when switching accounts. Reuse the same grouped result across ECharts, Recharts and a table.

## 0.8.0 — Explain and verify a chart value

Inspect individual current and previous amounts in React or an iframe. Look up an explained chart by request ID with `query trace`. Verify the same selection on a sealed local snapshot when the session, definitions, data and result still match.

## 0.7.0 — Follow queries and access changes across restarts

Opt into a bounded SQLite event journal with `OPERATIONS_RETENTION`. Export through `GET /api/operations` using a dedicated `operations:read` credential. Resume with the stream ID and cursor, deduplicate deliveries and detect missing history. Existing installations keep collection disabled.

## 0.6.0 — Protect metric changes and embed smaller charts

Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`.

## 0.5.0 — Test a dashboard before publishing

Test the draft against independent totals with `flashboard test` before handing it to the publisher. A mismatch exits 1. Missing evidence exits 2. Both block promotion. Use request IDs to trace queued, cancelled and completed queries.

## 0.4.3 — Choose a package for your embedded analytics project

The React, TypeScript client, schema and CLI packages now include task-specific examples and links to runnable projects. This maintenance release keeps the 0.4.2 API and service behavior.

## 0.4.2 — Connect through the official MCP Registry

The CLI and registry manifest now use the exact GitHub owner spelling in `io.github.NexusFox88/flashboard`. Upgrade all four packages and your image together. The service API is unchanged.

## 0.4.1 — npm distribution metadata

This distribution patch adds npm search metadata to the CLI. Its lowercase MCP name failed registry ownership validation. Use 0.4.2 for MCP setup. Use the [MCP setup guide](https://flashboard.mintlify.app/mcp-integration) to connect a local stdio client. The database service and its authorization rules are unchanged from 0.4.0.

## 0.4.0 — Review and deploy analytics from Git

Keep SQL datasets, metrics and dashboards with your application. Inspect a read-only plan, preview under a test tenant, apply the reviewed revision once and roll back the whole release. [Read the guide](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change).

## 0.3.3 — Use your own charts with governed metrics

Render a signed metric in your own KPI, ECharts panel or table. Read the authorized catalog, reconcile totals with the saved view and reuse the result when switching renderers. [Read the guide](https://flashboard.mintlify.app/embedding#use-your-own-chart-library).

## 0.3.2 — Embed one chart in a React page

Show a customer one saved total, trend or table in your React layout. Match your theme and run only the selected chart. Keep a separate dashboard for audiences with different access. [Read the guide](https://flashboard.mintlify.app/embedding#put-one-chart-in-a-react-page).

## 0.3.1 — Open an order and return to the same view

- [Open an order](docs/EMBEDDING.md#open-an-order-from-a-dashboard-row) by mouse or keyboard. Both the dashboard and the signed session must allow the action. The host authorizes each destination.
- [Save a private view](examples/bookmarks/README.md) and restore filters, comparison periods and drill position before the first chart query. Keep the record on your server and use an opaque reference in the URL.
- Renew access before restoring. A stale bookmark leaves the view closed until the viewer explicitly chooses a default. [Upgrade the renderer and controller together](docs/UPGRADE.md).

## 0.3.0 — Drive embedded analytics from your application

- Issue per-viewer grants for live and draft dashboards. Reduce access on the server and retire the previous login scope on downgrade.
- Use a signed application origin for the iframe controller. Refresh, read state and change authorized filters and comparison dates together. Older hosts can still observe events.
- Run `flashboard demo-controls comparison-demo` to check a dashboard against SQLite totals and test a visitor downgrade.
- Restoring a backup requires the original `CONNECTION_KEY`. Restored service credentials are disabled and saved viewer sessions are cleared. Reauthorize the host before accepting traffic.
- See [upgrade and rollback](docs/UPGRADE.md) before adopting the new fields.

## 0.2.2 — Review an embedded dashboard before publishing

- [Compare the underlying rows](docs/DRILLDOWN.md#compare-the-rows-behind-two-periods) for current and previous periods. Explore grouped differences, inspect a single side and download its scoped CSV. A missing time bucket disables the unavailable side.
- [Preview the draft in a signed iframe](docs/RELEASE_WORKFLOW.md#review-the-draft-in-your-app) alongside the live dashboard. CLI, SDK, MCP and HTTP use the same versioned candidate. Editing or publishing the draft ends access to the old preview.
- [Upgrade](docs/UPGRADE.md) packages and images together. Metadata format 26 is unchanged from 0.2.1. Draft sessions last at most five minutes and end on restart.

## 0.2.1 — SQL datasets in the default connector runtime

- Extracted PostgreSQL/psycopg2, SQLite/pysqlite and DuckDB now support SQL validation, bounded preview, saved datasets and signed-identity embedded queries through the existing SQLGlot compiler.
- The same routes support semantic grain checks and runtime fan-out guards. CLI, SDK and MCP share the existing authoring contract; no extra service or dependency is required.
- Preserve compiler binding boundaries through DBAPI execution, enforce read-only execution, expose safe failure categories and retain private author query diagnostics. SQLite result types and general PostgreSQL type modifiers remain unavailable through these drivers.
- All four npm packages and the base, native and Trino image profiles use 0.2.1. PostgreSQL SQL modeling through the default image is covered by public-registry acceptance on AMD64 and ARM64. See [SQL setup](docs/SQL_AUTHORING.md) and [upgrade instructions](docs/UPGRADE.md).

## 0.2.0 — Agent-authored analytics, ready to embed

- SQL validation, preview and saved parameterized datasets on supported native routes; semantic views, named metrics, ratios, calculations, grain checks and explicit related dimensions.
- Reporting calendars, date controls, period comparisons, calendar filling, running sums and moving averages, mapped filters, selection history, category/time drill and permitted source rows.
- Optional viewer explanations; private author SQL diagnostics with request IDs, parameter types, safe driver codes and queue/execution timing.
- Stdio MCP, scoped service credentials, bounded definition history, drafts, dependency checks, atomic publication and whole-component rollback.
- Persistent individual/login-group embed revocation, issuer revocation propagation, OIDC logout, process-local identity quotas and cancellation.
- Transactional SQLite metadata alongside JSON; both remain single-writer.
- **Breaking change:** dataset, semantic-view and dashboard PUT updates require the observed version. Missing conditions return 428; stale conditions return 412. Preserve the version from before editing.
- Service metadata format is 26. Upgrade matching packages/images with a backup; do not reopen upgraded state with an older binary. See [upgrade instructions](docs/UPGRADE.md), [downloads](docs/RELEASING.md#download-flashboard) and [deployment requirements](docs/PRODUCT_READINESS.md).

## 0.1.3

- Added `flashboard demo` to generate a complete local SQLite-backed embedded dashboard, private configuration and isolated Compose deployment without editing configuration.
- Added `flashboard init-oidc` with authorization-code + PKCE login, verified ID tokens, server-side tenant grants, session renewal and sign-out.
- Added browser acceptance for onboarding, OIDC login, tenant isolation, permission removal and logout; publication now requires this CI workflow.
- Unified the first-dashboard tutorial, iframe integration guide, README, Skill and generated host language.

## 0.1.2 — 2026-12-10

- Migrated integration packages and all internal imports to @flash_board, the verified npm organization. The CLI executable remains flashboard.
- Includes the supplied FlashBoard identity, losslessly optimized SVG assets, favicon routing and smaller studio logo.
- Pins generated deployments to the matching 0.1.2 image. All four npm packages are published under @flash_board with provenance; multi-platform containers use the matching 0.1.2 tags.

## 0.1.1 — registry distribution candidate

- Added deploy to generate a private, version-pinned Compose deployment without a source checkout or container build.
- Added gated npm/GHCR publication and independent public-registry acceptance on AMD64 and ARM64. Registry availability remains subject to successful publication and anonymous installation verification; candidate files alone do not establish availability.

## v0.1.0-preview.a0122e3 — 2026-12-10

[Release download](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.1.0-preview.a0122e3). Use service source a0122e326277a0bddbd9242b06d5ce45c1dc37db with its matching package archives. Package version remains 0.1.0; the commit suffix identifies this build. Existing hosts need the notification module and wiring; generate a separate starter and preserve your authenticated backend policy when upgrading.

- Fixed same-token iframe renewal: rotating the notification channel now revalidates and requeries even when the backend returns an identical signed token. A deterministic browser regression reuses the first real session to cover this case.

- Standard iframe hosts now receive origin/source/channel-validated dashboard status and per-chart query completion notifications. Session renewal rotates channels; logout clears the observer. Direct React consumers receive the same chart lifecycle through onQueryStatus.

- Direct React embedding exposes typed definition loading/error events and interactive filter callbacks. Stale requests cannot emit completion, and errors omit raw diagnostics/credentials. Definition loaded does not imply chart queries completed.
- Fixed filter callbacks returning values being mistaken for React effect cleanup functions.

## 0.1.0 — Initial release

Flashboard is an independently deployable embedded BI service for user-owned coding agents. Source and verified archives are available; the [public release](docs/RELEASING.md#download-flashboard) is available on GitHub, while npm and container-registry packages remain unpublished. Multiple preview commits share version 0.1.0, so record the exact source commit and match the service to its integration packages.

### Agent-to-dashboard workflow

- Discover connector capabilities and the real catalog; register explicit datasets, preflight definitions, execute bounded queries and save interactive dashboards through the JSON CLI or typed client. No hosted model runtime is required.
- Use doctor for read-only service diagnostics, live JSON Schemas for authoring and structured errors for repairs. Connection setup reports saved IDs and resume steps on partial failure. CLI JSON input is bounded; optional client/CLI deadlines do not automatically retry uncertain writes.
- init generates editable authoring examples, an iframe host, authenticated-backend adapter, renewal controller, Agent instructions and the starter license. Its JSON output identifies local-preview and existing-application integration paths.

### BI and embedding

- Structured parameterized queries support aggregates, distinct counts, conditional metrics, ratios, Boolean filters, UTC time buckets, sorting, bounded same-connection registered joins and paged detail results.
- Metric/table/bar/line charts support interactive filtering, multiple series, legend controls, declarative responsive layout and scoped CSV export. Revision-aware dashboard edits and dataset drift checks support ongoing maintenance.
- Short-lived embed sessions bind dashboard, renderer origins and optional mandatory row restrictions. Ordinary renewal preserves iframe interaction state. Host 401/403 stops retries and clears displayed content; explicit recovery loads a fresh session. Applications own login and row-policy decisions; already issued tokens remain valid until expiry or applicable dashboard invalidation.

### Deployment and delivery

- Run a single Node API/renderer service or the source-built Compose deployment. The independent connector worker reuses locally extracted engine code and maintained driver dependencies without starting the originating BI application. Existing native adapters remain available for compatibility. Consult [connector coverage](docs/CONNECTORS.md) for verified operations and extraction gaps; an installed engine class is not a certification.
- Single-writer metadata includes encrypted connection credentials, validated backups/restores, copy-based upgrades, offline connection-key rotation and bounded restart-based signing-key overlap. Preserve the matching data/key pair during upgrades.
- Four matching npm archives include standalone guides and licenses, with manifest/checksum verification. Source-matched CI retrieval records workflow evidence. Portable archives add a checksum for the complete deliverable; the first CI-uploaded archive passed checksum, extraction and installed-workflow acceptance (see the testing guide). See [release delivery](docs/RELEASING.md).

### Upgrade notes and current limits

Use the same source revision for service and packages. Keep the instance's secrets and metadata; do not run fresh setup over an existing deployment. A driver-profile change does not migrate saved connection schemes. Generate a new host in a separate directory and review its changes before updating an existing authenticated application; init does not migrate or overwrite existing projects.

Version 0.1.0 retains shared administration and single-process metadata. Registered joins are bounded, same-connection root joins; chained relationships/cardinality inference are not implemented. Configurable reporting timezones, richer chart configuration, freeform layout editing, individual-token revocation, multi-user administration and HA persistence remain gaps. Public registry releases and signed provenance are not implemented. See [product readiness](docs/PRODUCT_READINESS.md) and [verification scope](docs/TESTING.md).

## Earlier implementation notes

The following entries record the implementation sequence within the same version. Their references to newly added adapters or checks describe those stages, not additional release versions or a current per-backend support guarantee.

Connection maintenance: admin API, typed client and CLI now support renaming and validated credential replacement. Replacement preserves dataset/dashboard identifiers and revokes affected embed sessions; incompatible catalog changes are rejected atomically.

Single-writer deployment protection: exclusive metadata directory ownership, graceful executable shutdown, handler-drain-aware release and fail-closed crash recovery. Tests cover a competing process, abrupt termination, lifecycle failures and disconnected clients with pending writes.

Added dataset updates with saved-dashboard dependency validation and embed-session revocation; registered multi-backend routing, connector discovery, generic CLI connection configuration, and a real DuckDB adapter using the upstream MIT-licensed Node driver.

Added the mysql2-backed MySQL adapter, explicit MySQL identifier/parameter/time-grain compilation, verified TLS by default, pinned-key support for explicit plaintext connections, read-only transactions and bounded operations. Real MySQL integration now joins PostgreSQL and DuckDB in the verification suite.

Added typed connector capability discovery for agents and credential-free identification of existing connections. Registered capability limits are enforced before validation/execution, including signed row filters; legacy adapters explicitly report unknown capabilities.

Added live JSON Schema discovery and metadata-aware query/dashboard preflight across API, SDK and CLI. Preflight shares authoring validators without database execution or writes; dashboard filter controls now also check declared adapter operators.

Added explicit first/last null placement for sorting across PostgreSQL, DuckDB and MySQL, including aggregate/time aliases and bounded results. Existing queries retain backend-native defaults; connector declarations gate use of the new option.

Added single-field distinct counts and parameterized post-aggregation metric filters across PostgreSQL, DuckDB and MySQL. Query schemas, preflight, persisted metadata validation and connector capabilities cover both; real-engine tests prove tenant restrictions precede aggregation.

Added optional conditional dashboard updates through exact If-Match revisions, SDK expectedRevision and CLI --if-revision. Conflicts are checked atomically at commit and do not mutate metadata or revoke valid sessions. Dashboard responses expose ETag for HTTP clients.

Added live dataset catalog checks through API, SDK and CLI, reporting missing/unregistered columns and dependent dashboards without mutation. Checks distinguish unavailable databases from catalog drift and reject stale results after concurrent metadata changes.

Extracted metadata persistence from HTTP routing. Atomic replacement now advances visible memory before directory durability confirmation; confirmation failure freezes further writes rather than risking overwrite from stale memory. Storage errors are redacted and distinguish failed from uncertain commits. Fault-injection tests cover cleanup, retry, queued-write rejection and restart recovery.

Added ClickHouse through its official Apache-2.0 Node driver, typed parameters, catalog discovery, explicit UTC and aggregate semantics, precision-preserving JSON, resource limits and TLS/plaintext URI selection. Real ClickHouse tests cover the agent API to scoped chart/export path; CI provisions its own disposable service. Updated entry-point documentation to describe the multi-database product scope.

Added a multi-stage Node container and single-service Compose deployment with non-root/read-only runtime, persistent metadata volume and independent runtime secrets. Linux CI builds the actual image and exercises static serving, scoped PostgreSQL queries, native DuckDB and graceful persistent restart. No prebuilt image publication is claimed.

Same-document iframe session renewal now preserves filter values and expanded panels; the React component supports token-prop refresh too. New credentials are verified before use, prior content is hidden during validation/failure, chart results are tied to their request identity and late old results are discarded. Updated generated hosts keep the iframe stable. Component regression tests cover preservation, invalid-token recovery, dashboard switching and in-flight query races.

Added offline connection-key rotation into a new private directory, preserving the source for rollback. It shares credential encryption with the server, authenticates all records before writing, refuses active sources/existing targets and preserves dashboard revisions and embed sessions. Container packaging includes the maintenance command and CI verifies directory/key cutover with a real scoped query.

- Add Trino coordinator adapter, bounded/cancellable pagination and lossless numeric decoding; add isolated Trino 484 integration and installed CLI coverage.
- Add safe database failure reasons and retry hints, validated SDK diagnostics and agent recovery instructions; preserve DATABASE_ERROR compatibility and raw driver error redaction.
- Add deployment-wide EMBED_PARENT_ORIGINS browser framing policy for embedded pages, deny studio framing, and document distinct host/renderer origins with browser and container checks.
- Add admin dashboard-wide embed revocation through API, SDK and CLI; persist revision changes without editing dashboard content and verify restart, isolation and fresh-session recovery.
- Add portable not_in filters with explicit NULL/complement semantics across all five built-in adapters, signed row policies and aggregate filters; extend real-engine and installed CLI coverage.
- Extract deployment configuration validation from HTTP routing; reject malformed connection-key encodings, unsafe public frontend URLs and unusable header/port/path settings before opening metadata, while retaining proxy URL prefixes.

- Add read-only SQLite connector using better-sqlite3 in disposable deadline-controlled processes; extend portable SQL, real-file tests, installed CLI and container coverage to six adapters.

Added a distinct MariaDB adapter using mysql2, MariaDB statement deadlines and the shared verified SQL subset. Real MariaDB 11.4 tests cover catalog, six time grains, precision, null ordering, aggregates, exclusion filters, scoped embedding/export, write denial and timeout recovery. Independent installed-CLI checks exercise the same agent workflow; connector verification summaries now derive from completed workflows instead of manually maintained labels.

PostgreSQL, MySQL and MariaDB now consume query/catalog rows incrementally with 16 MiB serialized-data and 10,000-row retention budgets. Oversized results close the connection and return a safe resource_limit error without partial data. PostgreSQL uses an operation deadline alongside its server statement limit. Real-engine tests cover oversized cells, cumulative rows, subsequent recovery and successful bounded queries; these limits do not claim to cap individual incoming protocol buffers or total process memory.

Added ordered offset pagination across all seven built-in adapters, query preflight/schema discovery, SDK, CLI and embedded table charts. Scoped chart pages derive size and ordering from the saved definition and retain signed row restrictions. Tables reset paging on filter/credential changes, suppress stale responses, recover from empty pages and export the displayed page only. Offset pagination has a 100,000-row bound and does not promise snapshot isolation across source changes.

Added structured ratios of base aggregate metrics, with optional bounded scale, zero-denominator NULL handling and explicit approximate arithmetic. Ratio outputs participate in chart fields, aggregate predicates, sorting and pagination after signed row policies and base aggregation. Capability discovery gates custom adapters; schemas and generated agent guidance describe the operation without exposing raw SQL or recursive expressions.

Added metric-local structured filters for all six aggregate operators across built-in adapters. CASE-based inputs preserve query/interactive/signed tenant restrictions while allowing filtered numerators and unfiltered denominators in one result. Counts return zero for no matches; other aggregates return NULL. Metric condition fields participate in persisted dataset dependency checks, and custom connectors must declare conditional aggregate/operator support.

Added a SQL Server 2022 adapter using the MIT-licensed tedious driver, bound TDS parameters, UTC DATETRUNC, OFFSET/FETCH and exact JSON numeric transport. The adapter caps streamed JSON chunks, closes cancelled connections, and requires a SELECT-only principal. AVG and ratios use approximate floating-point arithmetic. The isolated real-engine and installed CLI checks are tracked in TESTING.md.

Separated portable query validation/authorization/composition from trusted SqlDialect strategies. Custom adapters can reuse the shared compiler with their own syntax and bound-parameter conventions; built-in strategies are immutable. Removed the PostgreSQL-specific compiler forwarding file and exported the generic compiler, strategies and extension types from the server entry point.

Added multi-series grouped bars and lines with up to eight named/color-configured output fields, shared axes, line patterns, responsive legends and keyboard point selection. Dashboard schemas, preflight, persistence and dataset compatibility checks validate every series field. Missing/invalid cells no longer become zeros, and missing line points no longer shift category positions or connect across gaps. Original values remain in details/CSV; plotting is approximate.

Added bounded all/any filter-expression trees for source rows, conditional metrics and aggregate/ratio outputs. The shared compiler preserves separate signed/viewer AND restrictions and dialect parameter binding; capability gates inspect every nested operator and metadata tracks expression dependencies. Agent JSON schemas share repeated definitions through $defs/$ref.

- Added a distinct TiDB connector using the existing mysql2 driver, with verified-by-default TLS, UTC sessions, prepared parameters, bounded execution/results and mandatory SELECT-only database grants. Added real TiDB SQL-engine CI fixtures and common BI/installed-CLI coverage; verification status is tracked in docs/TESTING.md.

- Unified API/CLI validation diagnostics with typed SDK access, machine-readable issue codes and JSON Pointers, precise nested semantic error locations, bounded output and unknown-key redaction. Added repair-loop and installed-package regression coverage.

- Added case-sensitive literal contains predicates across built-in SQL dialects, scoped query/metric/aggregate filters and text controls, with explicit custom-adapter capability gating and tests for wildcard literals, NULL and authorization boundaries.

- Added bounded HTTP handler/response and socket admission, configurable upload deadlines, immediate capacity rejection, early/chunked body-size enforcement and resource retention for aborted unfinished work.

- Added offline metadata inspection and authenticated copy upgrade, explicit legacy/current version handling, private durable destinations, refusal of unknown versions/active sources/overwrites, and preserved signed-session cutover and rollback verification. Runtime containers include the maintenance command.
