# Product readiness

Assessment based on the implemented repository and recorded local/CI verification, not market research.

## Verdict

The scope and architecture are sufficient to evolve as an independent product and distribute a clearly labelled developer preview. They are not yet sufficient to claim a production-ready multi-tenant BI service or a published stable release.

The product's core is a reusable service boundary: Database catalog → explicit dataset → structured query → versioned-by-update dashboard → scoped renderer. Agent integration works through a machine-readable CLI and typed API with no internal model runtime. User-facing outputs are a renderer and standard iframe/React integration. The remaining work should deepen this path instead of restoring unrelated full BI platform modules.

## Existing foundation

- Original implementation with package boundaries: schema, client, CLI, React, API, playground.
- Independent server secret generation, compiled server entry point, packed installable client packages.
- Generic generated iframe host with environment-only configuration, backend signing and agent instructions.
- The native compatibility runtime has eleven real-engine adapters: PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, DuckDB, SQLite, ClickHouse, Trino and SQL Server. Parameterized values, allowlisted datasets/columns, SELECT-only grants, backend-specific execution limits and concurrency bounds; see CONNECTORS.md for tested versions and boundaries.
- A separate extracted connector runtime and source-built Compose profiles, with backend selection behind the same execution boundary. Installed implementations and actually tested operations remain distinct; see [connector coverage](CONNECTORS.md).
- Scoped expiring embed capabilities, mandatory row restrictions when configured, dashboard-update invalidation.
- Actual external Codex authoring run plus browser validation; separate clean-directory distribution verification.

## Public developer-preview status and release gates

1. The project has its own Git history and the designated repository is NexusFox88/FlashBoard; the canonical GitHub Actions workflow has passed build, real PostgreSQL integration and packed-distribution tests. Keep requiring it for subsequent changes.
2. Choose and verify package/repository names, publish matching versioned artifacts with checksums and reproducible release automation. Local tarballs now carry a versioned manifest and SHA-256 checksum list; package identities, versions and internal dependency pins are checked before packing, and independent installation verifies these artifacts first. Successful connector CI runs now retain complete preview bundles with standalone verification tools and recipient instructions. The first bundle from commit 53d0ac4 was downloaded and passed both local distribution verifiers, including a real iframe browser check. The [public developer preview](RELEASING.md#download-the-public-preview) now hosts the accepted 3b5a4bf portable CI bundle and checksum as GitHub Release assets. Anonymous download, byte identity with CI and all four package hashes were verified after publication. The four @flash_board packages are published on npm with GitHub Actions provenance. Automated public release promotion remains pending.
3. Validate the single-service Node deployment in an external deployment environment. Built UI/API serving, Node instructions and a source-built container/Compose workflow are implemented. Linux CI builds and exercises container queries and persistent restart. Offline connection-key rotation is implemented as a copy migration with rollback evidence. Public image publication, online rotation and multi-process persistence remain pending.
4. Review shipped licenses/notices, dependency inventory, API versioning and disclosure of preview limitations. Current independent code carries MIT; preserve third-party notices.
5. A repeatable Chromium suite now covers iframe filtering, pagination, CSV, legend state, renewal, revocation and declarative responsive layout at desktop and narrow viewports. Require it in CI; expand browser coverage and accessibility/visual review before broader compatibility claims.

## Before production multi-user deployments

- Development source has scoped, expiring service identities and source boundaries; the host still owns customer identities. Verify these changes in matching published artifacts before production rollout.
- Robust metadata persistence with versioned migrations beyond the implemented legacy/v1-to-v2/current-copy workflow, concurrent process semantics and online key rotation (backup/restore and offline copy rotation are implemented); JSON and SQLite metadata stores remain single-process with exclusive directory ownership and documented crash recovery.
- Per-dashboard parent policy (deployment-wide framing allowlists are implemented), hot-reloaded signing-key management (development source now implements individual/login-group session revocation, issuer revocation propagation and OIDC logout; dashboard-wide revocation and restart-based signing rotation with bounded verification overlap are implemented), external audit export, distributed identity-aware request rate limits and deployment/network controls for database connection targets.
- The generated host renews sessions with bounded retries and preserves filters/expanded panels for same-document token changes; direct React embedding now exposes definition-loading/error and interactive-filter callbacks. Direct React and the generated iframe host now receive per-chart query lifecycle events; iframe notifications validate source, origin, channel and sequence. Aggregate rendering/paint completion and operational metrics remain pending.
- Per-process HTTP handler/socket admission and bounded body uploads are implemented; per-identity query quotas, bounded queues and process-local diagnostics are implemented in development source (see [query runtime](QUERY_RUNTIME.md)); distributed admission and proxy-level traffic controls remain separate work.
- Integration testing for data types, null/decimal/date behavior, large datasets and query plans; pooling and connection-cost measurements.

## Scope to keep narrow

Multi-backend OLAP connectivity is a core product requirement; PostgreSQL is the first verified adapter, not the product boundary. Reuse the extracted connector implementation and maintained driver dependencies behind the common integration boundary. Current priority is deployment, agent onboarding, authoring and embedding workflows; new connector expansion is deferred. Improve schema discoverability, query errors, declarative dashboard editing, authorization and iframe ergonomics. Add MCP only as a thin adapter over these stable operations if demanded by users; do not create a separate agent execution platform. Retain verified backend behavior when changing shared BI features. Track joins separately from connector coverage.

The strongest next milestone is that an outside developer can install, connect their own read-only database, let their agent author a useful dashboard, and embed it in an existing authenticated app without assistance. The standard onboarding and clean-install verification implement much of this milestone; source-built deployment packaging, public GitHub Release downloads and matching CI preview bundles are available. Public AMD64/ARM64 containers and archive-based installation without building source are available; npm installation is now available under @flash_board; an independent outside-user acceptance run is still needed to assess unassisted onboarding.

Development source now supports [per-login embed revocation](EMBEDDING.md#end-access-immediately-development-build) with a persistent bounded registry and checks before/after query execution. Existing public 0.1.3 artifacts do not include this extension. Recovery from an older backup requires a fresh signing key without overlap and revalidation of application/service grants; state rollback cannot preserve later revocations by itself.
