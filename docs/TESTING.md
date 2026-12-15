# Verification

For current publication and anonymous-install evidence, use [release downloads](RELEASING.md#download-the-public-preview). Dated implementation records below retain their original versions and local/CI status; they are historical evidence, not the current availability statement.

## Public release 0.2.2 — 2026-12-15

The [default](https://github.com/NexusFox88/FlashBoard/actions/runs/49563640409) and [native](https://github.com/NexusFox88/FlashBoard/actions/runs/49563652814) PostgreSQL runs installed version-pinned npm packages in a fresh directory with an empty cache. They pulled anonymous GHCR manifests by digest on Linux AMD64 and ARM64. Product source builds and local archives were disallowed. Each receipt records the published source revision, runtime image and `sourceBuildPerformed: false`.

The browser read the signed SQL dashboard (350), opened an unpublished comparison next to it, drilled into US for March 10 (120) and February 10 (100), and exported only February 10. After publication the preview was rejected. The renewed live frame showed the comparison on a narrow screen. Rolling back and renewing restored 350. The [SQLite and OIDC run](https://github.com/NexusFox88/FlashBoard/actions/runs/49563665208) checked the demo, login, tenant separation, logout and revocation on both architectures. Trino was verified at image publication, outside the PostgreSQL drill test.

## Comparison drill and signed draft review — 2026-12-14

Use a disposable PostgreSQL database with both tests/fixture.sql and tests/postgres-result-budget.sql, a read-only role and the SQL compiler. Run the semantic browser suite with BROWSER_SQL_DATASET=1 and BROWSER_SEMANTIC_VIEW=1. Add BROWSER_MCP_AUTHORING=1 to exercise the same flows via MCP.

- The comparison drill case follows a previous-series date into US, checks 120 versus 100, switches periods, renews the session and verifies the scoped CSV. A second chart checks an unpaired date. Schema tests exercise clipped intervals, leap dates, prior keys and invalid selections.
- The draft preview case mounts two real frames. The review frame shows the candidate title and scoped result while the live one keeps its original title. Verify filtering, session renewal, CSV, rejection after publication and the live dashboard after rollback. API tests also cover a draft-only ID, scope and origin checks, revocation, editing and deletion.
- The independent package check uses the installed CLI to issue a private draft session and read a chart. Local archives exercise the source tree. They do not change public registry versions.

## Coordinated draft, preview, publication and rollback — 2026-12-12

`tests/releases.test.ts` verifies SQLite and DuckDB sources with JSON and SQLite metadata. It checks unpublished query isolation, versioned edits/rebase, separate draft/publisher permissions, captured/current connection boundaries, invalid dependency rejection, publication and rollback commit failures, persistent release manifests, newly introduced dependents, created-asset removal, redo via rollback of rollback, and later-edit conflicts. Real SQL validation checks temporary identity non-persistence and changed physical source contracts; a held catalog operation verifies concurrent graph edits and credential revocation cannot commit. The stdio MCP test calls the actual create/check/preview/publish/read/rollback tools.

Final local full regression: 318 tests, 295 passed, 23 skipped because their external service environments were not configured, zero failures. The dedicated PostgreSQL fixture uses a SELECT-only role. Browser regression uses actual Chromium with MCP authoring and SQL semantic datasets: all 46 desktop/narrow cases passed. Its new release case checks that author preview leaves the original iframe title intact, publication changes it after host session renewal, rollback restores it, and the US filter plus scoped 3000 result survive both. Screenshots were inspected at both widths.

The work reuses existing metadata transactions and query execution. Author preview returns bounded query results; no public draft iframe or production deployment rollback is claimed. Public 0.1.3 artifacts do not include these additions.

The final local tarballs passed 38 independent installation/distribution check groups, including installed CLI draft creation, fresh SQL-context preview, dependency publication and complete rollback against the real PostgreSQL fixture. Build/types, formatting, documentation links/site synchronization and Skill validation passed. These archives are local build evidence; remote CI and public registry versions remain separate evidence.

The first remote run exposed a stale generated connector input schema and a MariaDB fixture assumption: CASE/NULL changes integer wire display width as well as nullability. The generated contract was synchronized, and the nullability-only test now uses explicit DECIMAL precision on both definitions. Production field/width checks remain strict. The corrected case passed locally on real MySQL 8.4; the regenerated connector contract and extracted PostgreSQL HTTP/query checks also passed. Subsequent GitHub Actions runs verify the correction across the configured real engines.

The corrected SQL case subsequently passed locally on MariaDB 11.4 too. The extracted-connector browser run exposed a missing capability distinction in the new lookup test. That test now reads the connection descriptor: native supported routes verify full lookup interaction; unsupported routes must reject with SEMANTIC_GUARD_UNSUPPORTED while the original iframe continues returning scoped US revenue of 3000 and excludes 99000. Both unsupported-route viewport checks passed on real extracted PostgreSQL. This is a tested refusal, not newly implemented grain protection for extracted connectors.

Linux browser cleanup also exposed a socket-close/last-audit-write race. The fixture now waits for the existing writer lease to be released before deleting its private directory, with a bounded timeout that still fails if draining stalls. The two affected SQL browser scenarios passed three repetitions in both viewports (12 checks); native MCP lookup and draft publication/rollback passed four additional viewport checks. No server authorization or shutdown durability was weakened.

## Run the tests

Run `npm ci` and `npm run build` before tests: workspace imports resolve to compiled packages.

## Real PostgreSQL integration

Create an empty dedicated test database. As its owner apply `tests/fixture.sql`:

```sh
psql "$FIXTURE_OWNER_URL" -v ON_ERROR_STOP=1 -f tests/fixture.sql
```

Provision a separate read-only login, grant CONNECT on that database, USAGE on public, and SELECT on all tables in the dedicated public test schema (the fixture includes sales, calendar, lookup and other synthetic tables). Set TEST_DATABASE_URL to that login's URI using your local environment or secret manager. Do not point this fixture at an existing application database. Tests read only synthetic fixture tables; API metadata is stored in a newly created temporary directory and removed afterwards.

```sh
npm run build
TEST_DATABASE_URL="$FIXTURE_READER_URL" npm test
```

Without TEST_DATABASE_URL, the PostgreSQL suite is explicitly skipped. The example sales.sql has a different, simpler dataset and is not the integration fixture.

## Recorded result — 2026-12-08

Build passed: package JavaScript and declarations, TypeScript checks, Vite frontend bundle. Real native PostgreSQL 17 on isolated port 55439: 16 tests passed, zero failures and zero skips (including the parent integration test). Compiled CLI health and dashboard list also succeeded against the running server.

Browser checks used the running studio on localhost:4173 and a separate host application on localhost:4174. Verified real chart results, country filtering across charts, View data expansion, iframe rendering without admin UI, and a signed CN restriction that remained enforced when the user selected US or cleared the filter. See embedded-dashboard.png and live-dashboard.png for recorded views. Browser checks were manual automation, not a committed end-to-end test runner. They do not demonstrate an independently running Claude/Codex session.

## Historical limits at the initial baseline

The paragraph below records the initial baseline, not current development capabilities. Consult the dated increments and PRODUCT_READINESS.md for subsequent changes.

Registered PostgreSQL, MySQL, MariaDB, TiDB, DuckDB, ClickHouse, Trino, SQLite and SQL Server adapters (per-engine evidence below and in STATUS.json); single server process and a local JSON metadata store. Shared admin credential; no user-management or HA control plane. Structured queries over registered root tables with bounded same-connection LEFT/INNER joins; no arbitrary SQL. A maximum of 8 concurrent database operations, backend-specific read-only execution, database grants and timeouts bound queries. Embed tokens expire and dashboard updates invalidate them; no individual revocation endpoint. Origin validation constrains the requesting document origin, not the parent framing site. Packages are locally buildable but not published to npm.

## Packed standard integration — 2026-12-09

Run `npm run pack:release`, then `TEST_DATABASE_URL="$FIXTURE_READER_URL" npm run test:distribution`. This installs actual release tarballs in a new OS temporary directory, initializes a generic host, starts an isolated API with new random secrets, connects to the fixture PostgreSQL through the installed CLI, creates and queries a scoped dashboard, and starts the generated host with only its own .env. It tests existing-directory/config refusal, signed host session queries, foreign-Origin denial and absence of admin secrets from HTML/session output. Temporary files and servers are removed afterwards. No machine-specific secret configuration is used. The baseline distribution test covers thirteen check groups; TEST_CLICKHOUSE_URL adds a fourteenth that uses the installed CLI to connect, create a dashboard, mint a scoped embed session and query/filter actual ClickHouse data. TEST_TRINO_URL adds another installed-CLI group; CI supplies all three fixture URLs.

This distribution test uses the same explicit TEST_DATABASE_URL fixture as the backend integration suite; the generated product does not depend on fixture schemas. The current host updates the existing iframe URL on renewal; the renderer validates refreshed credentials and preserves same-dashboard interaction state. Browser tests cover this behavior.

Date/time tests use the time_events fixture: UTC month/day/week/hour/quarter/year boundaries, an offset timestamp crossing a UTC month boundary, null buckets, raw timestamp range filtering and signed tenant restrictions. Existing local test databases must also load the time_events section and grant the reader SELECT on it.

Resource lifecycle tests exercise admin-only deletion, dependency errors, failure preserving live queries, removal of a dashboard referenced by an embed token, restart persistence and a controlled catalog-discovery/delete race. Distribution verification also deletes its resources using the installed CLI. No source database records are removed by these APIs.

Single-service deployment tests cover root/embed routes, asset MIME/cache headers, HEAD, protected API routes, unknown paths, malformed encodings, dotfiles, traversal and external symlinks. Distribution verification additionally fetches the actual Vite-built HTML and JavaScript from the compiled API server. This is HTTP/build verification; no new visual browser regression is claimed for this deployment change.

CSV tests cover field ordering, UTF-8, quoting/newlines/null values, formula neutralization, preserved numeric values, authorization error propagation and truncation metadata. The packed-distribution test uses a scoped token to export an actual PostgreSQL chart through the installed CLI, checks its 0600 file permissions and refusal to overwrite the same file.

Browser export verification (2026-12-09): the production-built renderer on 127.0.0.1:4180 was embedded by the standard host on port 4181. With alpha row scope and Country=US, a real browser download of Sale details produced two rows (alpha/US only), revenue sum 3000. A directly opened scoped embed also downloaded its metric CSV containing 3000. Downloaded bytes were parsed and asserted. Initial automation capture from a cross-site localhost/127.0.0.1 iframe timed out; this was not counted as successful file verification. The later same-site, cross-origin iframe download was captured successfully. Screenshot: ui-export.png.

Session renewal: controller tests use a deterministic clock to verify pre-expiry scheduling, overlapping request deduplication, wake handling, bounded retries, manual recovery, invalid-session rejection and ignoring results after stop. The React component regression test covers preserved filters/details, hidden content during validation/error, invalid-token recovery, dashboard switching and late old-credential query rejection. In the browser, a real 10-second host session renewed on the same iframe while Country=US and the expanded detail panel remained, with the actual PostgreSQL scoped total 3000. An invalid fragment hid the dashboard; a fresh session recovered the filter. Swapping to an independently signed beta policy produced 99000 for the same US filter, then renewing through the alpha host restored 3000. Browser evidence is local, not an automated CI browser suite.

MySQL integration: initialize a dedicated disposable MySQL instance with tests/mysql-fixture.sql, then set TEST_MYSQL_URL to its SELECT-only reader. If using explicit tls=disabled with caching_sha2_password, TEST_MYSQL_PUBLIC_KEY_PATH supplies a locally trusted server public key for the test URI. The CI fixture setup helper is restricted to an explicitly enabled loopback fixture; its self-signed TLS exception is confined to setup, not the production connector. CI declares MySQL 8.4; local integration used MySQL 9.5. Tests skip the MySQL integration if TEST_MYSQL_URL is absent.

## ClickHouse integration

Against a **new disposable** local ClickHouse server, set CLICKHOUSE_FIXTURE_SETUP=1 and TEST_CLICKHOUSE_ADMIN_URL to its loopback HTTP owner URL, then run `node tests/setup-clickhouse.mjs`. This creates a synthetic database and a SELECT-only fixture_reader account; it refuses a missing opt-in or non-loopback URL, and existing fixture objects cause an error. Set TEST_CLICKHOUSE_URL to `clickhouse://fixture_reader:clickhouse-fixture-only@127.0.0.1:8123/flashboard_fixture` (adjust port), build, then run npm test. With no TEST_CLICKHOUSE_URL the real integration test explicitly skips. No customer service is required.

Coverage includes actual catalog/schema checks, six UTC bucket grains, explicit null ordering, exact distinct counts and post-aggregate filters, empty-input semantics, signed tenant restrictions, interactive filters, injection values, CSV export, limits/truncation, quoted identifiers, UInt64 and Decimal precision, and source-account INSERT denial. CI provisions ClickHouse 26.9.50.8 and runs the same suite; local validation used its official macOS ARM64 binary. TLS/cloud configurations are not exercised by the loopback plaintext fixture.

## Standalone container verification

After building packages and initializing the isolated PostgreSQL fixture, build `docker build -t flashboard:verify .` and run `TEST_CONTAINER_IMAGE=flashboard:verify TEST_DATABASE_URL="$FIXTURE_READER_URL" npm run test:container` on Linux with Docker. The script uses host networking only for the disposable test so the container can reach the fixture's loopback listener; the shipped Compose deployment uses its own network instead. It creates uniquely named containers/volumes and random runtime secrets, and cleans up only its own resources.

Checks include non-root execution, read-only code, absent source/config/development inputs, actual compiled frontend/embed routes, unauthenticated API denial, connector discovery, PostgreSQL queries with signed tenant restrictions and interactive filters, native Linux DuckDB loading/querying, and graceful stop/start with the persisted dashboard and existing embed session. CI builds from source (including a generated .env that must be excluded from the build context) and runs these checks. This is a Linux amd64 deployment test, not a public registry publication or cross-platform certification.

Connection-key rotation tests verify all four connector URI forms survive decryption/re-encryption and are delivered unchanged to the executor boundary. They cover source ownership, identical/invalid/wrong keys, corrupted ciphertext, existing destination refusal, private permissions, unchanged source bytes and released leases. A real PostgreSQL test queries the rotated instance and the rollback source with the same scoped session (5400 total / 3000 filtered). Linux container verification runs the shipped maintenance command in a network-disabled helper, then recreates the service on the new directory/key and queries with its original session. Rotation itself is independent of database type; this does not claim separate post-rotation live queries against every engine.

## Trino integration

CI starts a disposable `trinodb/trino:484` coordinator with the memory catalog and access-control files under tests/trino. After build, `TRINO_FIXTURE_SETUP=1 TEST_TRINO_ADMIN_URL=trino://fixture_owner@127.0.0.1:8080/flashboard_fixture node tests/setup-trino.mjs` creates only synthetic fixture tables; setup rejects non-loopback hosts and other catalog names. Never point it at an existing service. `TEST_TRINO_URL=trino://fixture_reader@127.0.0.1:8080/flashboard_fixture npm test` enables the real-engine suite. Without that variable it explicitly skips. Transport tests still run locally, including an actual HTTP deadline/redirect test and mock pages for precision, retry, cancellation and bounds. Set the same reader variable for test:distribution to add installed-CLI coverage; with PostgreSQL, ClickHouse and Trino it reports fifteen check groups. This does not require credentials for any external cloud warehouse.

Verified at b7e63ec in [GitHub Actions 48138513997](https://github.com/NexusFox88/FlashBoard/actions/runs/48138513997): 56 tests passed with zero failures/skips, fifteen distribution groups and nine container groups. This includes actual Trino 484 execution; other catalogs and authenticated TLS deployments require their own evidence.

## Agent-facing database diagnostics

`database-failure.test.ts` verifies exact-code allowlists, cross-engine separation, unknown codes/message-only errors, prototype-name rejection, Node transport causes and the typed SDK getter. With the four service fixture URLs it also verifies actual missing-relation errors. `executor.test.ts` covers unknown and typed failures through the HTTP/embed boundary and subsequent successful recovery without changing row policies. Trino transport tests additionally cover 401/403 and safe protocol error-name mapping. The distribution verifier runs an invalid SUM over a PostgreSQL text field through the installed CLI and checks safe JSON diagnostics with nonzero exit status. This adds one group: fourteen baseline distribution groups, sixteen with ClickHouse and Trino enabled. Native errors not in the allowlist remain unknown; no exhaustive vendor-error coverage is claimed.

Diagnostics verification: [GitHub Actions 48140334340](https://github.com/NexusFox88/FlashBoard/actions/runs/48140334340) at c19d94b passed 62 tests (zero failures/skips), sixteen distribution groups and nine container groups. The four real source-change tests and installed CLI error path passed.

## Parent framing policy

Frontend HTTP tests cover default compatibility, studio denial, configured/empty parent lists, canonicalization, malformed origins/directives, GET/HEAD and encoded embed paths, and independence from request Origin/Referer. The container verifier passes EMBED_PARENT_ORIGINS through its runtime environment and asserts the actual HTML headers. Local Ego Lite browser verification used the built frontend on port 4192 and hosts on 4193/4194: the allowed host loaded the renderer (its missing-token screen, no data access), the unlisted host was blocked, the studio was blocked even from the allowed host, and an unlisted outer ancestor blocked a nested embed through the listed inner host. This is local browser evidence; the CI assertions inspect HTTP headers, not a browser engine.

Parent-policy implementation 874169d passed [GitHub Actions 48141946653](https://github.com/NexusFox88/FlashBoard/actions/runs/48141946653): 63 tests with zero failures/skips, sixteen distribution groups and nine container groups, including runtime CSP header assertions.

## Dashboard-wide embed revocation

`embed-revocation.test.ts` exercises the public API/client with an isolated executor: embed denial, invalid input and missing-resource no-write behavior, preserved dashboard content, old read/query/export rejection before execution, other-dashboard isolation, stale conditional edit conflict, fresh session success, persistent restart and concurrent monotonic revocations. The independent distribution verifier additionally uses the installed CLI and a real PostgreSQL source: revoke, reject an old scoped chart query, reissue, then query the same tenant-scoped 5400 total. This adds one distribution group (fifteen baseline, seventeen with ClickHouse/Trino). No cancellation of in-flight work or individual-user revocation is claimed.

Revocation verification: [GitHub Actions 48143487902](https://github.com/NexusFox88/FlashBoard/actions/runs/48143487902) at 4f4fa91 passed 64 tests with zero failures/skips, seventeen distribution groups and nine container groups. The independent installation test caught and verified the correction of the initial CLI command grouping.

## Cross-engine exclusions

The shared assert-exclusions suite runs through real PostgreSQL, DuckDB, MySQL, ClickHouse and Trino integrations. It checks that in/not_in partition the same rows, empty sets, NULL membership, injection values, NULL-valued aggregates, signed tenant exclusions, interactive exclusions and scoped CSV. Schema/compiler tests cover bounded-array validation and bound values in all dialects; capability tests reject exclusions for a declared adapter lacking not_in. The independently installed CLI discovers not_in and executes an exclusion against the PostgreSQL fixture, yielding the scoped CN total 2400 after excluding US. No new renderer selection widget is claimed.

Exclusion verification at 82410d2: [GitHub Actions 48145099081](https://github.com/NexusFox88/FlashBoard/actions/runs/48145099081) passed 65 tests (zero failures/skips), seventeen distribution groups and nine container groups. The same exclusion contract executed in all five real-engine integration suites.

## Startup validation

Configuration tests cover generated secrets, canonical Base64 rejection, secret redaction, frontend URL normalization/proxy prefixes, malformed URL credentials/query/fragment/control characters, header-unsafe administrator tokens, invalid ports/paths and failure before metadata creation. The independent distribution verifier also launches the compiled server with invalid PUBLIC_APP_URL, blank PORT and malformed CONNECTION_KEY; it requires a nonzero exit, a safe setting-specific error and no created data directory. This adds one distribution group (sixteen baseline, eighteen with ClickHouse/Trino). Valid generated configurations continue through the full container and integration tests.

Startup verification at f484fed: [GitHub Actions 48146454197](https://github.com/NexusFox88/FlashBoard/actions/runs/48146454197) passed 67 tests with zero failures/skips, eighteen distribution groups and nine container groups. The compiled-server startup rejection checks and valid container startup both passed.

## SQLite integration

`sqlite.test.ts` creates disposable real SQLite files; no service or credential is required. It runs the common catalog, null ordering, aggregate/exclusion and scoped embed/export contracts, plus exact integer/text transfer, write denial, oversized rows/results, missing-file refusal, unknown-column errors, six UTC buckets and subprocess deadline recovery. Build before testing: the executor runs the compiled sqlite-worker.js even when the parent is executed with tsx. Distribution verification always adds an installed-CLI SQLite workflow, making seventeen baseline or nineteen groups with ClickHouse/Trino. Container verification adds a native Linux SQLite query through the isolated process (ten groups). Native builds on other platforms may need the toolchain documented by better-sqlite3.

## MariaDB integration

CI starts a disposable MariaDB 11.4 service on port 3307. `MARIADB_FIXTURE_SETUP=1 TEST_MARIADB_ADMIN_URL=... node tests/setup-mariadb.mjs` creates synthetic data and a SELECT-only user; never run it against an application database. Set `TEST_MARIADB_URL=mariadb://fixture_reader:mysql-fixture-only@127.0.0.1:3307/flashboard_fixture?tls=disabled` for tests and independent distribution verification. The MySQL contract test runs separately for MariaDB; mariadb.test.ts additionally checks precision, read-only grants, deadline recovery and route validation. MariaDB adds one installed CLI workflow group (twenty groups with all CI services). Local runs without a MariaDB URI explicitly skip its integration tests.

## Result-budget regression

`result-budget.test.ts` uses real PostgreSQL/MySQL/MariaDB views producing either one heavily escaped text field or many one-megabyte rows. Both must fail with resource_limit, after which fresh queries/catalog discovery succeed. A one-row query remains successful and reports truncation. Unit checks cover UTF-8/JSON escape accounting, metadata and row-count boundaries. PostgreSQL disposable fixture setup additionally applies tests/postgres-result-budget.sql and grants SELECT on its two views; MySQL/MariaDB fixture setup includes the same cases automatically. No large strings are stored in these fixture tables.

## Ordered table pagination

All seven engine integration suites call assertPagination: direct offsets, ordered raw and aggregated pages, final/empty pages, signed tenant restrictions, interactive filters, page CSV and invalid/unordered requests. pagination-renderer.test.mjs verifies filter/credential reset, stale response suppression, disabled navigation, empty-page recovery and current state. Installed CLI verification uses chart page against real PostgreSQL with both tenant and country filters; this adds one group (twenty-one with all CI services).

Local Ego Lite browser verification used a real PostgreSQL iframe: alpha rows 900 → 1200 → 1500; filtering US reset to page one 1200, next returned 1800 and disabled Next. Downloaded sales-page-2.csv contained exactly US/1800.00. This was a local browser check, not a remotely executed browser CI suite.

## Aggregate ratio contracts

Each real-engine aggregate suite runs assertRatios: floating division/scaling, numeric source/output name collisions, signed tenant and interactive filtering before aggregation, zero denominator, empty input, grouped ratio predicates, ordering, time groups, duplicate aliases and CSV output. ratio-schema.test.ts rejects missing operands, cycles, arbitrary expressions and invalid scales and compiles quoted aliases across all dialects. Independent installed CLI verification checks ratio preflight plus PostgreSQL tenant-scoped average revenue 1350, and 1500 with US filtering; this adds one check group (twenty-two with all CI services).

## Conditional aggregate contracts

Every real-engine aggregate suite calls assertConditionalAggregates: all six operations, simultaneous filtered/unfiltered metrics, metric-local versus signed tenant scope, interactive narrowing, ratios, injection values, NULL membership/exclusion, empty input, time-group parameter ordering and CSV. Schema tests bound per-metric filters, reject undeclared custom-driver capabilities/operators before driver invocation, and ensure persisted metric-condition fields cannot outlive dataset registration. Installed CLI verification checks tenant alpha's US subtotal 3000 over total 5400, then 100 percent after interactive US filtering; this adds one distribution group (twenty-three with all CI services).

The conditional AVG fixture uses DECIMAL(18,2) on MySQL/MariaDB. With their default div_precision_increment=4, AVG is returned with six fractional digits (local MySQL 9.5 returned the exact string 1016.666667 for 3050/3). The cross-engine comparison uses a 1e-6 tolerance for this fixture; the adapter preserves the returned decimal string rather than pretending the backend produced more digits.

## SQL Server fixture

`TEST_MSSQL_URL` enables the SQL Server 2022 real-engine suite and installed CLI workflow. CI starts a dedicated Developer-edition container, then runs `tests/setup-mssql.mjs` with `MSSQL_FIXTURE_SETUP=1` and a loopback-only `TEST_MSSQL_ADMIN_URL`. The setup creates a new synthetic database and a SELECT-only login; it is not an application migration. The reader URI uses `tls=trust` only for this isolated self-signed fixture.

Coverage includes the shared aggregate/conditional/ratio/exclusion/pagination/null-order contracts, six UTC grains, signed tenant policies, injected values and export, plus precise bigint/decimal output, dotted and quoted columns, real write denial, deadline/recovery, missing-source diagnostics and streaming result budgets. Local runs without a SQL Server URL skip these checks explicitly. No SQL Server browser UI or Azure authentication certification is implied.

Verified in [CI run 48164582392](https://github.com/NexusFox88/FlashBoard/actions/runs/48164582392), implementation commit f6b8382: 88 tests passed, zero failures/skips, 24 independent distribution groups and 10 container groups. The container check discovers all eight adapters but runs live database queries against PostgreSQL, DuckDB and SQLite; SQL Server live queries run in the integration and independent installed-CLI suites.

## SQL dialect extension

`custom-dialect.test.ts` imports the compiled server entry point and its generated declarations, extends the SQLite syntax with named placeholders, and executes against a real SQLite database through the HTTP API. It verifies signed tenant policy, conditional aggregation, ratio composition, ordered chart pages, injection-like values, CSV and rejection of unregistered or non-exposed fields before execution. A separate check rejects invalid authorization predicates and unknown/prototype dialect names and verifies built-in strategy immutability. Build before tests; this intentionally checks the compiled extension boundary.

For the initial extraction, a one-time differential comparison against the pre-refactor compiler checked 217 combinations across seven syntax strategies (MariaDB shares MySQL) with identical SQL and parameter arrays. That comparison is migration evidence, not a substitute for the maintained real-engine integration suite. All eight engine suites remain required for compiler changes.

Dialect extraction verified at 90588cb in [CI run 48167082849](https://github.com/NexusFox88/FlashBoard/actions/runs/48167082849): 90 tests passed with zero failures/skips across all eight engines, 24 independent distribution groups and 10 container groups.

## Multi-series comparison charts

The common eight-engine aggregate suite now also saves and reads a multi-series dashboard, rejects unknown output fields in preflight/create, and checks both conditional indicators under signed and interactive restrictions and CSV export. Schema tests reject ambiguous y/series definitions, unsupported chart types, duplicate/excessive fields and unsafe colors; metadata tests reject missing projected series fields. Renderer tests cover grouped bar placement, shared coordinates, line gaps, null/blank/boolean handling, extreme finite values, exact-value tooltips and keyboard selection. The independent installed CLI test saves a comparison chart and verifies tenant totals 5400 and US subtotal 3000.

Local browser verification used a real isolated PostgreSQL fixture in a separate-origin iframe host. Keyboard selection of the CN conditional series showed 2400.00/1500.00, and its actual downloaded CSV contained those same values and no other tenant. Mouse selection of the US conditional bar showed 3000.00/1800.00 and refreshed the monthly chart. Desktop and 390px viewport checks verified legends, grouped bars, missing-value line behavior and readable responsive axis text. See [desktop evidence](multi-series-dashboard.png) and [narrow viewport evidence](multi-series-mobile.png). This is recorded browser verification, not a new automated browser CI runner.

Multi-series implementation a99c605 passed [CI run 48171054174](https://github.com/NexusFox88/FlashBoard/actions/runs/48171054174): 94 tests, no failures/skips, 25 independent distribution groups and 10 container groups.

## Boolean expression verification

The shared eight-engine suite exercises nested source all/any groups, metric conditions, aggregate-output groups, ratio composition, UTC grouping, pagination, empty sets, NULL membership and CSV. A deliberately matching beta branch returns beta rows to an administrator but zero beta contribution to an alpha-scoped embed session; interactive filters still narrow the entire result. Injection-like strings remain bound values. Schema tests enforce depth/width/total leaves and metric-alias scope, metadata tests detect nested source dependencies, and custom adapter tests reject unsupported trees and nested operations before driver execution. The independent installed CLI test returns 1800 for an OR expression under alpha policy, then NULL when an exposed CN filter excludes it.

Machine-readable schemas now share repeated shapes via standard $defs/$ref. The compact query schema is approximately 5 KB instead of the initial 62 KB inline expansion; cross-field/depth/total-leaf rules are enforced at runtime and exposed by preflight. No interactive condition-tree editor or new browser behavior is claimed for this authoring/API extension.

Boolean expressions verified at d87eb54 in [CI run 48173281271](https://github.com/NexusFox88/FlashBoard/actions/runs/48173281271): 97 tests passed with no failures/skips, 26 independent distribution groups and 10 container groups.

## TiDB fixture

CI starts `pingcap/tidb:v8.5.3 --store=unistore --path=""` on loopback port 4000. This is the actual TiDB SQL engine with local storage, not a MySQL substitute or distributed TiKV/TiFlash certification. Setup requires `TIDB_FIXTURE_SETUP=1` and a loopback `TEST_TIDB_ADMIN_URL`; `tests/setup-tidb.mjs` creates synthetic fixtures and a SELECT-only reader. It is intended for a fresh disposable instance and is not idempotent.

Set `TEST_TIDB_URL` to the reader URI when running tests or distribution verification. Without it, real TiDB tests are explicitly skipped. Tests include the shared aggregation/expression/time-series/filter/embed/CSV contract, exact BIGINT/DECIMAL transport, denied direct DELETE, slow-query timeout and subsequent recovery, row/byte budgets and redacted missing-source diagnostics. The installed CLI uses the same reader and workflow as other remote engines.

TiDB verification completed in [run 48176246638](https://github.com/NexusFox88/FlashBoard/actions/runs/48176246638), commit b0028f9: 102 tests passed, zero failed/skipped; 27 distribution groups and 10 container groups passed. The initial timeout fixture used SLEEP, which TiDB interrupted by returning a result rather than an error; it was replaced with an expensive aggregate over a cross-product to test query-timeout errors and subsequent recovery. Local PostgreSQL/DuckDB/SQLite regression passed 83 tests with 19 unavailable-service skips; the zero-skip result is remote CI.

## Agent validation diagnostics

[CI run 48178285089](https://github.com/NexusFox88/FlashBoard/actions/runs/48178285089) at 3aa1731 passed 105 tests with no failures/skips, 28 independent distribution groups and 10 container groups. All nine real-engine suites remain enabled. New checks cover exact nested semantic-error paths, repair and revalidation, duplicate identifiers, missing fields, JSON Pointer escaping, unknown-key redaction, bounded diagnostic output and typed SDK handling of malformed/legacy details. HTTP preflight tests retain no-SQL/no-write and scoped-access denial assertions; the clean-installed CLI verifies the public shape and generated agent guidance. This is API/CLI and programmatic repair evidence, not a new external coding-agent or browser session.

Local regression passed 86 tests with 19 unavailable-service skips and 23 distribution groups. The zero-skip nine-engine evidence comes from the remote run.

## Literal text search

[Run 48181259903](https://github.com/NexusFox88/FlashBoard/actions/runs/48181259903), commit 75b96e1, passed 107 tests, zero failures/skips, 29 independent distribution groups and 10 container groups. Shared real-engine tests run on all nine adapters and verify case distinction, literal wildcard/punctuation needles, empty strings, NULL aggregate results, nested predicates, metric conditions, signed contains restrictions, interactive narrowing, forbidden source fields and scoped CSV. SQLite additionally tests positive Unicode and punctuation matches. Schema rejects non-string/NUL needles and number search controls; missing custom capabilities or dialect hooks fail before execution. SQL Server exposed an empty-needle difference; the compiler now explicitly implements the shared non-NULL contract instead of weakening assertions.

Local PostgreSQL/DuckDB/SQLite regression passed 88 tests with 19 unavailable-service skips and 24 distribution groups. The installed CLI returned tenant-scoped US revenue 3000 for U and no matching rows for a literal percent. Actual local Ego Lite interaction with a PostgreSQL-backed cross-origin iframe verified U search, details 3000.00/1800.00 and a real CSV download; percent produced empty results and Clear restored both authorized markets. Test browser and temporary services were closed. No chart styling changed.

## HTTP capacity and upload lifecycle

[Run 48183201252](https://github.com/NexusFox88/FlashBoard/actions/runs/48183201252), commit 96000df, passed 111 tests, zero failures/skips, 29 distribution groups and 10 container groups. Tests use real local TCP sockets and HTTP requests to exercise a saturated handler limit, explicit 429/Retry-After, caller abort while database work remains pending, recovery after completion, timed-out partial bodies, declared and chunked bodies over 1 MiB, malformed JSON, early disconnect and unchanged metadata. A separate connection-limit test holds a socket without sending headers, observes excess TCP connection rejection, then verifies recovery. Configuration boundaries and compiled process startup rejection are covered; existing directory-lease/shutdown and all nine real database suites remain enabled.

Local regression passed 92 tests with 19 unavailable-service skips and 24 distribution groups. These tests establish bounded admission/upload behavior, not sustained load capacity, per-identity fairness or network-level denial-of-service resistance.

## Metadata inspection and copy upgrade

[Run 48185153035](https://github.com/NexusFox88/FlashBoard/actions/runs/48185153035), commit 5aec335, passed 114 tests, zero failures/skips, 29 distribution groups and 11 container groups. Tests verify pure legacy normalization, rejection of explicit zero/unknown versions and malformed envelopes, safe CLI diagnostics, no destination on invalid metadata or wrong keys, active-source refusal, no overwrite, original source bytes/hash, private destination permissions, preserved encrypted credentials and revisions. Real PostgreSQL starts from both the upgraded copy and rollback source; the original signed session returns tenant-scoped revenue 5400 in each.

The Linux runtime image includes the maintenance script. Its actual container test runs offline inspect/authentication/copy upgrade without network, compares source hashes, starts from the copy with the original key/session, then performs the existing separate key-rotation cutover from the original source. Local tests passed 95 with 19 unavailable-service skips and 24 distribution groups; the zero-skip and container evidence is remote CI. There is no online migration or speculative future-version conversion.

## Internal relational compiler groundwork

[Run 48187752136](https://github.com/NexusFox88/FlashBoard/actions/runs/48187752136), commit b9636f3, passed 118 tests, zero failures/skips, 29 independent distribution groups and 11 container groups. Existing nine-engine suites remain green. Four new tests cover the internal relation planner: actual SQLite/DuckDB composite tenant-aware LEFT/INNER joins, joined-field aliases, unmatched NULLs, grouped/conditional aggregates and ratios, separate signed restrictions outside OR, interactive narrowing, bound injection-like values, pagination and ordinary duplicate-match fanout. A real PostgreSQL self-join preserves scoped country totals. Invalid join shapes, non-exposed keys and duplicate output mappings are rejected.

An intentionally incomplete ON condition demonstrates that a root tenant restriction cannot fix cross-tenant lookup matches: owners must define tenant equality when business keys are not globally unique. Built-in dialect SQL-shape checks do not certify JOIN execution on the other six engines. Public query/dataset schemas still reject join definitions; no new HTTP, CLI, persisted metadata or renderer feature is claimed. Registration/catalog validation, schema upgrade, drift/update/session behavior, capability opt-in and full multi-engine join verification remain required before enabling agent-facing joins. Local regression passed 99 tests with 19 unavailable-service skips and 24 installed-distribution groups. No UI behavior changed.

## Shared relation catalog dependencies

[Run 48189177084](https://github.com/NexusFox88/FlashBoard/actions/runs/48189177084), commit 15ac9a9, passed 123 tests, zero failures/skips, 29 independent distribution groups and 11 container groups. Dataset registration/update, credential replacement compatibility and drift checks now consume one catalog inspector backed by the same physical-field map as compilation. Existing real-engine, concurrency, stale discovery and no-mutation tests remain enabled. Five new catalog tests cover non-exposed ON keys, loss of root or joined keys even while all exposed fields remain available, missing aliases/tables/schema matches, repeated source relations, malformed mappings and preservation of single-table unregistered-column diagnostics without mutating catalog snapshots.

These new joined catalog cases use controlled catalog snapshots, not live DDL or public joined registration. Actual relational execution evidence remains the preceding SQLite/DuckDB/PostgreSQL tests. Public join input, metadata persistence/version upgrade, capability opt-in, joined dataset session invalidation and other-engine join semantics remain pending. Local tests passed 104 with 19 unavailable-service skips and 24 independent distribution groups; the zero-skip result is remote CI. No UI behavior changed.

## Public registered joins and metadata version 2

[Run 48191721756](https://github.com/NexusFox88/FlashBoard/actions/runs/48191721756), commit 3bc83e7, passed 125 tests, zero failures/skips, 30 independent distribution groups and 11 container groups. The shared real-engine suite now registers joined datasets through the public API on all nine backends. It checks composite LEFT/INNER joins, unmatched NULLs, exposed aliases including dotted names, joined-field grouping/sums, signed tenant restrictions outside OR, interactive narrowing, CSV, catalog diagnostics, failed update preservation, rename preservation and session invalidation after changing JOIN type. ClickHouse NULL/ALL settings and SQL Server flat JSON output are exercised against their actual engines.

A separate real SQLite lifecycle test uses repeated business keys across tenants, confirms composite tenant-key isolation, rejects non-exposed query keys, restarts from saved version-2 metadata with the original scoped session, then drops a physical join key and verifies drift despite intact exposed columns. Incompatible dataset/connection changes do not write metadata, and switching to an adapter without join capability is refused. Registered unknown/custom capabilities must opt in. Metadata tests cover legacy/v1 normalization, actual offline v1-to-v2 copy with unchanged source, and rejection of old-format join properties/malformed mappings. Prior maintenance and container cutover checks now target version 2.

The clean-installed CLI registers a joined PostgreSQL dataset, checks relation dependencies, creates a chart, signs an iframe session and retrieves US revenue 3000 through a joined-field filter. Local regression passed 106 tests with 19 unavailable-service skips and 25 distribution groups. Actual Ego Lite browser interaction with a separate-origin PostgreSQL-backed iframe verified joined market filtering, exact details 3000.00/1800.00, a downloaded CSV with those values and aliased fields, and Clear restoring both alpha markets. Browser task space and temporary services were closed.

Coverage is bounded: the shared nine-engine fixture uses self-lookups; the separate SQLite/DuckDB tests use distinct relations and demonstrate duplicate-match fanout. This is not certification of every join topology, backend version, catalog, data type or large-data query plan. No inferred tenant equality, uniqueness/cardinality enforcement, cross-connection joins or chained relationships are claimed. Public schema, contract and generated agent instructions describe those boundaries.

## Interactive legend visibility and filter reset

[Run 48194036726](https://github.com/NexusFox88/FlashBoard/actions/runs/48194036726), commit 54d5dd2, passed 126 tests, zero failures/skips, 30 independent distribution groups and 11 container groups. The new mounted-renderer test checks hidden-series marks and aria-pressed, stable colors, visible-only axis scaling, all-hidden recovery, complete detail/CSV data, no additional query on toggles, preservation across a pending filter query and client replacement, and reset on changed chart definitions. It also verifies a dashboard switch sends one query with empty filters, rather than using the prior dashboard's filters. The former mount effect that reset an already-empty filter state caused an extra initial query; synchronous identity-aware filter state removes that duplicate. Existing stale-response, renewal, pagination and nine-engine suites remain enabled.

Local tests passed 107 with 19 unavailable-service skips and 25 distribution groups. Real Ego Lite interaction used the PostgreSQL-backed joined iframe: keyboard-hiding Total revenue survived US filtering and rescaled the chart to the visible 1800 series; details still showed total 3000.00. Hiding both series preserved controls/details, and the actual downloaded CSV retained both 3000.00/1800.00. Show all restored the bar series; the line chart's legend also toggled independently. The screenshot was visually inspected. Temporary browser space and services were closed. This is local browser evidence plus CI component tests, not a new automated CI browser suite. Visibility remains a display preference, not authorization or persisted dashboard configuration.

## Repeatable iframe browser regression

Run against the dedicated PostgreSQL database initialized from `tests/fixture.sql`, with its read-only reader URI supplied explicitly:

```sh
npm ci
npm run build
npx playwright install --with-deps chromium
TEST_DATABASE_URL='<isolated fixture reader URI>' npm run test:browser
```

The [official Playwright browser installation](https://playwright.dev/docs/browsers) installs the Chromium test runtime and Linux system dependencies. This is a development-only dependency. The suite starts isolated API metadata and an actual CLI-generated host on separate loopback origins, generates temporary secrets, and removes its own services and files afterwards. It does not read local developer environment files, modify database fixtures or reuse an existing preview server. Missing database configuration fails explicitly.

Three scenarios run at desktop (1280×900) and narrow (390×844) viewports: joined-field filtering, keyboard legend toggles, real CSV downloads and table pagination; automatic ten-second session renewal and manual renewal preserving the same iframe document, filters, expanded details and legend state; and real dashboard revocation clearing old data/export before authorized recovery. Renewal requires successful requests for all three charts with the newly issued credential. The revocation case deliberately injects host-signing unavailability; query execution and authorization still use the actual API and database.

The suite uses no retries or mocked clocks. Trace/video recording is disabled to avoid retaining bearer credentials in network artifacts; failure screenshots contain only synthetic fixture data. Local Chromium passed all six checks. GitHub Actions runs the same suite after clean-installed distribution verification. This is Chromium viewport coverage, not Firefox/WebKit certification, a full accessibility audit or browser testing against every database engine; the separate real-engine suites cover SQL behavior.

Verified at dbdacfa in [CI run 48196969950](https://github.com/NexusFox88/FlashBoard/actions/runs/48196969950): 126 tests passed with zero failures/skips across all nine real-engine suites, 30 independent distribution groups, all six Chromium checks and 11 container groups. Local regression passed 107 tests with 19 unavailable-service skips, 25 distribution groups and all six browser checks. Manual renewal waits just over one second after automatic renewal so second-resolution signatures produce a distinct URL; each renewal must then complete three actual chart requests. No clock mocking or retry-based pass is used.

The suite also covers host login failure recovery: the host session endpoint is deliberately intercepted with HTTP 401, no first retry occurs after the former one-second deadline, and a visibility event does not restart requests. An explicit refresh after restoring the endpoint obtains a real signed session and renders actual scoped PostgreSQL results. A subsequent 401 clears the already rendered iframe content; another explicit recovery loads the dashboard again. Error response text is not displayed. This scenario runs at both viewport sizes; it exercises the generated host's HTTP authentication boundary, not an external identity provider. Controller unit tests separately cover 403 and other permanent HTTP errors, transient backoff, exhausted retry budgets and manual recovery.

## Agent-authored responsive layout

[Run 48198748500](https://github.com/NexusFox88/FlashBoard/actions/runs/48198748500), commit 7586017, passed 128 tests with no failures/skips, 30 independent distribution groups, eight Chromium browser checks and 11 container groups. Layout schema tests cover optional defaults, bounded integer spans, boolean row starts, rejection of raw styles and metadata round-trips/rejection. The dashboard revision test verifies an invalid layout changes neither the persisted file nor active capability, while a valid layout-only update persists without changing the query and revokes prior sessions. Shared real-engine tests save/read layout through scoped sessions on all nine engines; the clean-installed CLI preserves layout alongside real scoped query results.

Browser tests measure actual card positions/sizes for 8/4 columns, a full-width table, explicit row starts with 3/3/6 spans, array/reading order and vertical stacking. They resize the dashboard component to 700px and 900px inside an unchanged wide iframe to verify container-based behavior, and repeat at a 390px viewport. Existing filtering/export/pagination/renewal/revocation cases remain enabled. Desktop and narrow synthetic screenshots were visually inspected. Narrow layouts use a real single-column grid, avoiding the accumulated gap width of an otherwise empty twelve-column grid. The renderer uses [named CSS container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries); unsupported browsers receive full-width cards.

Local regression passed 109 tests with 19 unavailable-service skips, 25 distribution groups and all eight browser checks. Layout is declarative width/row-start control with content-driven height; there is no freeform positioning, drag editor or browser-wide compatibility certification.

## Recoverable connection setup

[Run 48200266701](https://github.com/NexusFox88/FlashBoard/actions/runs/48200266701), commit f6125ea, passed 131 tests, zero failures/skips, 31 independent distribution groups, eight Chromium browser checks and 11 container groups. The CLI now reports saved connection IDs and test/catalog stages when discovery fails after registration. Unit cases verify validated cause diagnostics and suppression of raw messages/credentials, and preserve the original error when registration itself fails. A compiled CLI against the actual API injects test/catalog failures, verifies the encrypted saved record and resumes discovery without creating duplicates. The injected executor is a controlled failure test, not a database compatibility claim.

The separately installed CLI additionally exercises a real PostgreSQL failure by selecting a randomly named nonexistent database on the isolated fixture server. It observes the partial-setup diagnostic, repairs the saved connection using the actual reader URI, runs the returned test/catalog commands and checks connection counts before cleanup. Existing successful installed workflows for other configured engines remain enabled. The fixture explicitly sets the generic connection environment variable so an inherited developer setting cannot redirect the initial PostgreSQL check.

Local tests passed 112 with 19 unavailable-service skips, and 26 distribution groups. This change affects CLI orchestration and agent guidance, not renderer behavior; the remote eight-case browser suite remained green. A lost registration response is still an uncertain mutation, and neither name-based idempotency nor automatic connection deletion is claimed.

## StarRocks 3.5.21

[Run 48204223164](https://github.com/NexusFox88/FlashBoard/actions/runs/48204223164), commit e6a0059, passed both jobs. The main suite passed 133 tests with no failures/skips, 31 independent distribution groups, eight Chromium checks and 11 container groups. The separate StarRocks job passed three real-engine tests with no failures/skips and 27 distribution groups, including its clean-installed CLI connect/catalog/dataset/dashboard/embed/filter flow. The distribution groups overlap between jobs and are not 58 unique scenarios.

The dedicated job runs `starrocks/allin1-ubuntu:3.5.21` with a single FE/BE and a synthetic SELECT-only reader, apart from the nine-engine job's resources. To reproduce with a fresh disposable loopback instance, explicitly set STARROCKS_FIXTURE_SETUP=1 and TEST_STARROCKS_ADMIN_URL, run `node tests/setup-starrocks.mjs`, then supply the reader TEST_STARROCKS_URL to `npx tsx --test tests/connectors/starrocks.test.ts`. Missing reader configuration fails rather than reporting a skipped dedicated suite. The setup creates only its known fixture database and requires a fresh instance; do not target production. It probes actual table creation/read before fixture loading, because heartbeat Alive can precede backend disk/tablet readiness. Capacity protections are not disabled.

The existing MySQL-compatible API workflow was extracted without changing its assertions and reused on StarRocks: catalog, registered joins, scoped filters outside OR, all six time grains, aggregates/conditions/ratios, pagination, literal text search, multi-series layout metadata and CSV. Additional direct tests verify exact BIGINT/DECIMAL values, returned-byte rejection followed by fresh connection recovery, a syntactically valid DELETE denied by native permission code 5203, slow-query rejection between four and ten seconds followed by recovery, and redacted missing-table classification. Unit checks map native StarRocks codes without changing MySQL diagnostics or guessing from error messages.

Initial verification caught an invalid DELETE fixture and StarRocks-specific permission numbering; both were corrected rather than accepting any rejection as proof. Intermittent early table creation exposed the storage-readiness race. A provisional runner disk cleanup did not resolve it and was removed once logs showed ample space; the storage probe is the final fix. The successful run above contains no lowered capacity threshold.

Local PostgreSQL/DuckDB/SQLite regression passed 114 tests with 19 unavailable-service skips; earlier local independent package verification passed 26 groups. StarRocks evidence is remote, not a local engine run. Internal-catalog single-node plaintext tests do not certify external catalogs, TLS/cloud authentication, distributed performance or all data types.

## Bounded signing-key overlap

Local verification for this change passed build, 118 tests with zero failures and 19 unavailable-service skips, 26 clean-install distribution groups and formatting checks. New tests cover wire-compatible HMAC signing, exact verification deadline, two previous keys, immutable/strict/redacted configuration and validation before storage. A real PostgreSQL restart switches signing keys without rewriting metadata: old and new sessions both retain alpha revenue 5400 during overlap, wrong origins fail, dashboard revocation rejects both, the old key expires in the running process, and the new session survives restart after removing previous keys. The compiled distribution rejects malformed PREVIOUS_TOKEN_SECRETS before creating storage. Remote [run 48206368043](https://github.com/NexusFox88/FlashBoard/actions/runs/48206368043), implementation commit 8fe9a77, subsequently passed: 137 main tests with zero failures/skips, 31 distribution groups, eight Chromium checks and eleven container groups. The separate StarRocks job passed three real-engine tests and 27 overlapping distribution groups. This run validates the new signing lifecycle and regresses existing engine/browser/container behavior; it does not claim live container secret hot reload.

## CLI invocation boundary

The complete CLI grammar is checked before authentication configuration, JSON input reads, network calls or local initialization. Compiled-process tests send extra arguments to delete/create/update/embed/connect/init commands, including unsupported dry-run and misspelled revision options, and assert exit 1, structured USAGE_ERROR, redacted diagnostics, zero requests and no created host directory. A valid delete reaches the controlled API once. Parser tests retain stdin, positional chart options, aliases and paired revision semantics. The clean-installed CLI additionally rejects `connections delete ID --dry-run` against the actual PostgreSQL-backed workflow and confirms the saved connection remains available. Generated agent instructions include the repair procedure.

Local build and regression passed 120 tests with zero failures and 19 unavailable-service skips; 27 independent distribution groups and formatting passed. Remote [run 48207895056](https://github.com/NexusFox88/FlashBoard/actions/runs/48207895056), implementation commit a10aff9, passed 139 main tests with zero failures/skips, 32 distribution groups, eight Chromium checks and eleven container groups. The separate StarRocks job passed three real-engine tests and 28 overlapping distribution groups.

## Release artifact integrity

Packing validates common package versions and exact internal dependency pins, stages the four npm archives, and emits a versioned manifest plus SHA256SUMS. Independent distribution verification checks those files before installing filenames from the manifest. Regression tests reject changed bytes of equal length, missing archives, symlink substitution, path substitution, incomplete/duplicate package lists, mismatched checksum lists and inconsistent package identities/versions/dependency ranges. Valid external peer ranges remain supported. This checks integrity and consistency, not publisher authenticity or cross-machine build reproducibility.

Local clean dependency installation, build, 122 passing tests (19 unavailable-service skips, zero failures), 28 distribution groups and formatting checks passed. The real PostgreSQL and SQLite installed-package authoring/embed flows consumed the verified archives. See RELEASING.md for commands and remaining public publication work.

Remote [run 48209284102](https://github.com/NexusFox88/FlashBoard/actions/runs/48209284102), implementation commit ba8edae, passed 141 main tests with zero failures/skips, 33 distribution groups, eight Chromium checks and eleven container groups. The separate StarRocks job passed three real-engine tests and 29 overlapping distribution groups. Both jobs packed and installed through the new manifest verification path.

## Doris 3.0.8 and shared-driver compatibility

[Run 48217416316](https://github.com/NexusFox88/FlashBoard/actions/runs/48217416316), implementation commit 94c8732, passed all three jobs: 144 main tests without failures/skips, 33 distribution groups, eight Chromium checks and eleven container groups; Doris four tests and 29 distribution groups; StarRocks three tests and 29 distribution groups. Distribution groups overlap between jobs. Doris exercises the unchanged common BI workflow and independent installed CLI, exact numeric values, native AVG scale, a genuine LOAD privilege denial with the row retained, result-budget rejection/recovery, timeout/recovery and redacted generic missing-source failure.

Verification first exposed a bundled-JDK cgroup-v2 startup failure, an invalid readiness table name, the mysql2 optional prepare-header field bug and native decimal/error differences. The final implementation documents each separately; no raw SQL interpolation or privilege bypass was introduced. The final container test checks all eleven connector IDs in sorted order. The driver patch is exact-version/hash guarded, protocol-tested and applied by both container dependency stages. Local regression passed 125 tests with 19 unavailable-service skips before remote certification; Doris evidence is remote, not a local engine claim.

The user subsequently corrected the expansion strategy: retain this verified work but prioritize bulk reuse of upstream BI connector implementations through a unified integration boundary. See CONNECTOR_REUSE.md; further one-engine-at-a-time native expansion is not the roadmap.

## Documentation and onboarding examples

After `npm run build`, run `npm run docs:check`. This checks local inline Markdown link destinations and heading anchors in the README, docs, generated host guides and workflow examples, and validates the four JSON example files against the built public schemas. Remote URLs are not fetched. It does not prove database field existence or replace the installed-CLI/iframe workflow checks.

## Independent connector image recovery drill

`scripts/verify-upstream-image.mjs` now includes a stopped-volume recovery drill in both existing Linux image jobs (base/PostgreSQL and Trino). It uses a unique disposable named volume and retains the same randomly generated secrets across maintenance/restart. After creating a real connection, dataset, saved metric dashboard and tenant-scoped session, it stops the API, runs the shipped backup and restore commands in one-off containers, authenticates restored credentials with metadata inspect, and starts the image against the restored directory. It then tests the original connection and queries the original chart using the original scoped session, asserting the tenant's expected total. Containers and the test volume are removed afterward.

This exercises image maintenance commands and volume persistence; it does not execute the Compose shell helper, off-host snapshot transfer or disaster recovery on a different machine. The PostgreSQL and Trino image verification steps in [run 48237119111](https://github.com/NexusFox88/FlashBoard/actions/runs/48237119111), commit 39c5d4d, completed successfully with this drill. The overall workflow subsequently completed successfully, including its later installed CLI/iframe and browser checks. This evidence is for commit 39c5d4d; later commits require their own CI results. The drill does not contact production databases or use operator secrets.

## Authenticated host adapter integration

`tests/authenticated-session-integration.test.mjs` runs the generated backend adapter against an isolated real Flashboard API and the dedicated read-only PostgreSQL fixture. Synthetic opaque login sessions map to application-side permissions. Alpha and beta sessions on the same saved dashboard return 5400 and 99700 respectively; browser-supplied empty row restrictions and an unauthorized dashboard ID are ignored. Scoped sessions cannot list connections, and response bodies contain no admin/database credential. Removing permission or login returns 403/401 without another signing call. This verifies policy-to-token-to-query behavior; it does not exercise an external login provider or imply immediate revocation of already issued tokens. Missing TEST_DATABASE_URL skips the test; CI's fixture-enabled unit suite includes it.

## Repository screenshot scope

The six earlier PNGs in this directory are historical verification captures. Their session-status wording and displayed controls can predate current behavior; they are not current UI specifications. All six were visually inspected along with the SVG logo during the independent-product review, with no old-product wordmark observed. This visual check does not establish code provenance or ownership of every dependency.

[Current renderer preview](dashboard-preview.png) was captured from the current built renderer using tests/browser/runtime.mjs, an isolated signed alpha session, the independent connector executor and the dedicated PostgreSQL fixture. The browser loaded the real charts/table and fonts before capture. The scoped renderer was opened directly for a complete page screenshot, avoiding host-iframe clipping; it is not evidence of the host login UI. No live customer data or credential-bearing browser address is included. The screenshot was visually inspected for complete chart/table layout. Historical screenshots remain unchanged.

## Portable archive recipient acceptance

[Upstream run 48250797030](https://github.com/NexusFox88/FlashBoard/actions/runs/48250797030) at 869730516de6ac6d0076319163375b0a3a9af921 completed successfully and uploaded both the directory artifact and portable archive artifact 16258822036. The latter was downloaded as published, without local rebuilding/repacking. Its outer SHA-256 matched, the archive contained the expected nine files, and the shipped verifier accepted all four packages with the exact workflow sourceCommit. The extracted directory then passed the independent installed CLI/real PostgreSQL/scoped query/filter/CSV/generated-host and Chromium iframe verifier. The replay checkout differed only in release notes and their document-check inclusion; runtime/packages/templates were unchanged. This verifies the actual CI archive delivery path, not permanent hosting, signed provenance or every later commit.

## Period comparison execution

`tests/comparison-query.test.ts` runs against real native SQLite/DuckDB/PostgreSQL and extracted DuckDB/PostgreSQL. It independently expects tenant-alpha current/prior totals 230/150, change 80, per-period AOV 230/7 and 25, category-only periods, negative and zero baselines, SQL NULLs, custom/year baselines, conditional aggregates, distinct counts, aggregate filtering/order/pagination, scoped CSV, SQL identity isolation and dependency protection. PostgreSQL/DuckDB also verify the exact 0.01 difference between decimal values above JavaScript's safe integer range. The extracted DuckDB division path now requests SQLAlchemy Float(53), avoiding binary32 rounding.

The browser suite in SQL/semantic mode passes 26 desktop/narrow tests, including comparison KPI formatting, grouped current/previous series, positional time trends with both original dates, baseline-only points, host-authorized filtering, session renewal and raw CSV decimals. This is local Chromium evidence, not remote CI or public-package verification. Private worker tests reject unresolved, extraneous and unsupported comparison context before opening a source. Unsupported connectors must opt in explicitly; the current comparison suite does not certify all engines or alternative weekday/anniversary bucket alignment.

Final local evidence for this increment: build/pack passed; the full suite ran 256 cases with 233 passed and 23 skipped for unavailable engine/runtime environments. Private Python worker/query/time tests passed 15 cases, Node transport tests passed 10, and the isolated packed-package distribution flow passed including comparison authoring, positional time-series updates, signed query and dual-date CSV. The 23 skips remain unverified in this run; no all-engine or public release claim follows from these counts.

`tests/comparison-series.test.ts` independently checks clipped edges, unequal lengths, empty periods, overlapping windows, leap days, DST 23/25-hour days and the 1,000-bucket planning bound. Real comparison tests execute positional series on all five tested routes, including overlapping and baseline-only windows, New York's different offsets across months, and native SQL datasets with signed identity. The service freezes windows before bucket planning; the Node connector bridge replaces injected private series mappings. Metadata v14 rejects timeAlignment in older envelopes. At that increment, automatic empty-date filling, alternative alignment policies and comparison-window controls remained outstanding; the calendar-fill increment below now covers the first item.

## Calendar filling

`tests/calendar-fill.test.ts` verifies native SQLite/DuckDB/PostgreSQL and extracted DuckDB/PostgreSQL with the same independent fixture expectations. Signed tenant-alpha rows produce revenue `[10,7,0,NULL,NULL]`, counts `[1,1,1,1,0]` and missing flags `[false,false,false,false,true]`. Tests also cover authorized NULL groups, no invented groups when the source is empty, baseline-only groups, semantic ratios and formats, native SQL identity parameters, aggregate filtering, pagination, CSV, fixed calendar grids with additional date filters, empty instant windows and metadata v15 compatibility. Registry tests caught and now prevent dispatch to adapters that have not declared calendar-fill support.

The SQL/semantic Chromium suite passed 28 desktop/narrow cases. Calendar checks apply a host-authorized filter, renew the iframe session, inspect exact zero/NULL/absence values and download scoped CSV. Desktop and narrow screenshots were visually inspected; date ticks were reduced and table dates kept on one line after the first narrow capture exposed overlapping labels. Private Python checks passed 16 cases and real Node connector transport checks passed 11, including regeneration of caller-supplied private calendars.

Final build and archive packing passed. The full local suite ran 262 cases: 239 passed, 23 skipped for unavailable engine/runtime environments, zero failed. The independent directory distribution verifier installed the packed archives and passed the CLI calendar authoring, signed query, missing-flag CSV and generated-host workflow alongside existing SQL, semantic and comparison checks. This is local source/archive evidence; public 0.1.3 and remote CI have not been updated by this increment. Cumulative totals, moving averages and additional engine calendars are not certified by these results.

## Running sums and moving averages

`tests/calendar-fill.test.ts` now also checks window metrics on all five calendar routes. Independent inputs `[10,7,0,NULL,NULL]` must produce cumulative `[10,17,17,17,17]`, two-bucket mean `[10,8.5,3.5,0,NULL]`, and minimum-two-observation mean `[NULL,8.5,3.5,NULL,NULL]`. Tests preserve per-group partitions, NULL groups, full-window calculation before aggregate filtering/paging, descending display order, semantic format inheritance, SQL identity isolation, signed CSV and separate comparison calculations. A shorter baseline must leave absent date/window outputs NULL. `tests/window-metrics.test.ts` rejects unsafe cumulative inputs, nested windows and ambiguous/invalid frames; registry checks reject undeclared support before adapter dispatch.

The SQLAlchemy DuckDB route initially returned current values instead of two-bucket means. The real-engine test exposed positional binding order between a parameterized CASE in window ordering and the frame bound. The compiler now uses the supported `NULLS LAST` expression, retaining SQLAlchemy window compilation without bound ordering constants. Private worker tests also reject non-additive running sums and invalid observation thresholds before opening a source.

Final local evidence: full suite 263 cases, 240 passed, 23 unavailable-environment skips, zero failures; Python 17 passed; real Node transport 11 passed. The SQL/semantic Chromium suite passed 28 desktop/narrow cases, including cumulative/average series, signed filtering, renewal, formatted data details and raw CSV. Both calendar screenshots were visually inspected. Build/pack, independent-directory archive installation, installed CLI analytic values and scoped CSV passed. Documentation sync and Skill validation passed. These results do not certify skipped engines, remote CI, or the still-published 0.1.3 packages/images.

## Interactive comparison controls

`tests/comparison-controls.test.ts` verifies declared bindings, unique control ownership, defaults, preserved fixed ranges, invalid selection types and immutable inputs. The five real routes in `tests/comparison-query.test.ts` verify authorized totals 230/150, reversed custom periods 150/230, prior-year baseline 75, a fixed March-only intersection with a February selection, semantic formats, scoped CSV and metadata v17 downgrade rejection. `tests/date-control-state.test.mjs` checks atomic draft/apply behavior, callbacks, renewal, new-dashboard defaults and discarded late comparison responses.

The complete Chromium suite passed 30 desktop/narrow cases. The new scenario changes baseline mode, selects two custom periods, checks only mapped charts re-query, receives a fresh calendar notification, applies a dimension filter, renews the session, exports exact scoped values and resets defaults. A final two-case replay after tightening calendar binding and widening the narrow dropdown also passed; both screenshots were visually inspected. Existing generated host messages continue to carry only control counts, never selected dates or baseline values.

Final full local suite: 264 cases, 241 passed, 23 unavailable-environment skips, zero failures. Build/pack and independent-directory installed CLI acceptance passed, including saved comparison controls and explicit selection/export through the installed packages. The distribution fixture's control default was aligned with its existing custom baseline after the verifier detected a mode mismatch. These are local source/archive checks, not public 0.1.3 or remote CI certification.

## MCP stdio and embedded workflow

`tests/mcp.test.mjs` launches the compiled CLI with the official MCP client over stdio. A real synthetic SQLite source supplies independent totals (all tenants 100029, scoped tenant 30). The test creates a semantic metric and dashboard, validates an optimistic update conflict, saves a private scoped session, queries/exports it, generates a host, checks viewer/service permissions and revocation, and rejects overwrite/path traversal. Configured credentials and session bearer material must not appear in tool responses. When `SQL_PYTHON` is configured it also exercises SQL validation and identity-bound preview.

`BROWSER_MCP_AUTHORING=1` makes the existing browser fixture create its connection, SQL/table datasets, semantic views, dashboard and host via an actual MCP child process. It leaves runtime authorization on the normal host/service path. Reproduce the focused embedded regression with the dedicated PostgreSQL fixture and SQL Python runtime:

```sh
BROWSER_MCP_AUTHORING=1 BROWSER_SQL_DATASET=1 BROWSER_SEMANTIC_VIEW=1 npm run test:browser -- --grep 'joined iframe|real automatic and manual renewal|generated host receives'
```

Local evidence for this increment: 287 full-suite cases, 264 passed, 23 environment skips, zero failures; the six desktop/narrow MCP authoring browser cases passed. Independent archive installation verifies installed MCP query/CSV against PostgreSQL, tenant scope, viewer-write rejection and packaged upstream notices. This verifies the MCP protocol and real rendering, not a live Claude/Codex configuration or external unassisted acceptance. Public 0.1.3 and remote CI remain separate release gates.

## Same-statement grain enforcement

`tests/grain-guard.test.ts` uses native PostgreSQL, DuckDB and SQLite table and SQL datasets. It verifies independent tenant totals, real one-to-many self-join/UNION fan-out rejection, NULL keys, empty source/results/pages, aggregate filters, bound user/identity parameters, private CSV, output-alias collisions and v22 downgrade rejection. A real SQLite source is modified immediately after a check statement: the check returns its original consistent observation, and the next guarded query rejects the newly duplicated key using exactly one statement. A statement-less trusted adapter retains explicit two-query author checks and refuses enforced execution instead of silently weakening it.

`tests/semantic-grain.test.ts` now exercises one-statement summary/duplicate observations and metadata/credential races. Existing SQL/calendar/connector regressions also cover the extracted shared symbolic-binding pass. The SQL/semantic Chromium suite enables enforcement on its root sales view; it covers queries, format, filtering, pagination, CSV, drill/history/renewal and an explicit grain violation followed by repair. The invalid model suppresses the affected charts/data/export and emits failure notifications while an unrelated inline detail chart remains available. The complete desktop/narrow browser suite passed 42 cases. Independent installed-package verification enables enforcement on a saved SQL semantic view and retains named metric, scoped iframe and CSV checks. These are local checks, not certification of every connector, a remote CI run, or public release 0.1.3.

Final local suite for the grain-enforcement increment: 296 cases, 273 passed, 23 unavailable-engine skips and zero failures. Type, format, documentation synchronization and Skill validation passed. Public artifacts and remote CI were not changed by these local checks.

## Internal semantic lookup planning

`tests/semantic-lookups.test.ts` exercises the internal relationship planner and runs its generated plans through the existing guarded compiler and real native PostgreSQL, DuckDB and SQLite execution adapters. Synthetic orders and customer lookup data are shared in the marked section of `tests/fixture.sql`. Independent expectations are scoped revenue 82, five orders and total AOV 16.4; unmatched and NULL customer references retain revenue 12 in the NULL group. A second tenant reuses the customer ID and has revenue 99999. Duplicate target matches, duplicate source keys and NULL source keys reject results even with high offsets, aggregate filters or narrower authored category filters. It also checks multiple roles, quoted aliases, unselected fields, alias collisions, preserved filterability, incomplete composite keys, mismatched types/connections and rejected target conditions/composed sources.

All six new cases passed. The complete local suite ran 302 cases: 279 passed, 23 unavailable-environment skips, zero failures. Build, formatting, local documentation links and documentation synchronization passed. Use the canonical `postgresql://` fixture URI for the SQLAlchemy path; the native PostgreSQL adapter also accepts `postgres://`, but that shorthand is not interchangeable in this test configuration. These tests establish internal planning/execution behavior, not a publicly usable relationship-query interface. HTTP persistence/lifecycle integration, authorization-race tests, explanations, installed-package flows and real browser lookup interaction remain required before enabling the public query field. No new release or remote CI result is claimed.

## Semantic lookup API and embedding

The subsequent integration exposes `semantic.relatedDimensions` through the existing query schema. `tests/semantic-lookup-api.test.ts` runs real PostgreSQL, DuckDB and SQLite services and verifies scoped industry AOV, target filters, source drill/paging, CSV, related-source explanation privacy, usage discovery, incompatible updates, session invalidation, duplicate-match rejection and metadata restart. SQLite additionally changes the target model/dataset during actual statement execution and revokes the querying credential; each stale response is refused. A restarted adapter without statement execution rejects lookup preflight and execution without dispatching an unchecked query. Metadata v22 cannot contain the new field; v23 revalidates referenced dimensions and relationships on load.

The full MCP-authoring SQL/semantic Chromium suite passed 44 desktop/narrow cases. Its added lookup scenario creates resources through MCP, loads the real iframe, filters the related field, downloads scoped CSV, drills and pages source rows, renews the session, then changes the related model and observes its updated provenance. Desktop/narrow screenshots were inspected and horizontal-overflow assertions passed. After the final unresolved-lookup guard, the two new browser cases were replayed successfully on the packed build.

Final local regression: 305 cases, 282 passed, 23 unavailable-environment skips, zero failures. Build and archive packing passed. Independent-directory installation passed all 36 distribution checks, including installed CLI lookup definitions, scoped AOV, related usage and filtered CSV, alongside existing installed MCP and generated-host checks. The verifier's initial cleanup missed the added model resources; dependency-ordered cleanup fixed the RESOURCE_IN_USE failure without changing server protections. Formatting, documentation synchronization and Skill validation passed. These are development source/archive results; public 0.1.3 artifacts, remote CI and independent external-user acceptance remain separate gates.

## Bounded definition history and conditional restore

`tests/asset-history.test.ts` exercises real SQLite sources on JSON and SQLite metadata backends. It covers retained/imported versions, immutable snapshots, RFC 6902 differences, count/byte retention, current/historical connection scopes (including unchanged dependent views after dataset migration), read-only and embed denials, SQL identity and downstream compatibility, concurrent stale restores, restart, deleted assets and transaction rollback under a SQLite write trigger. History excludes connection secrets and temporary SQL validation identities. `tests/mcp.test.mjs` invokes all four history tools through the compiled CLI and official stdio client.

Final local regression: 312 cases, 289 passed, 23 environment-dependent skips, zero failures. The first run exposed a legacy migration test fixture that retained v24 history while pretending to be unversioned; the fixture now removes that field, leaving strict loader rejection intact. Build, type and format checks passed. Full MCP/SQL/semantic browser verification passed all 44 desktop/narrow cases; the lookup case restores a historical model, observes monotonically advancing version 3 and retains the US selection after host renewal. Screenshots at both widths were inspected.

Independent temporary-directory installation of locally packed archives passed 37 distribution checks, including installed CLI history/diff/restore against a PostgreSQL semantic model. Documentation and Skill validation passed. These are local source/archive results, not newly published registry artifacts, remote CI evidence or independent external-user onboarding. Draft publication and dependency-wide rollback remain incomplete.

## 2026-12-13 — extracted SQL datasets after 0.2.0

The default connector runtime now reuses the SQL authoring and checked-query compilers for PostgreSQL/psycopg2, SQLite/pysqlite and DuckDB. These source checks preceded the 0.2.1 release. Public 0.2.0 acceptance remains separate evidence above; 0.2.1 public acceptance records are attached to its GitHub Release.

Local verification uses the locked SQLGlot and connector virtual environments plus a dedicated PostgreSQL 17 container initialized from `tests/fixture.sql` and `tests/postgres-result-budget.sql`. Queries use its SELECT-only fixture reader; SQLite and DuckDB tests create disposable real database files.

- Full suite: 342 cases, 317 passed, 25 environment skips, zero failures. Other database service fixtures were not started locally.
- Extracted-mode authoring/lifecycle/grain/binding tests, automatic lookup tests and statement diagnostics/cancellation: 33 cases, 29 passed, four unrelated native-engine fixture skips. Set `TEST_SQL_EXECUTOR=upstream`, `CONNECTOR_PYTHON`, `SQL_PYTHON` and `TEST_DATABASE_URL` to reproduce the workflow's explicit test list.
- Private Python statement protocol: three cases covering actual DBAPI literals and repeated bindings, empty result types, truncation, database-level read-only rejection and redacted errors. The existing worker suite passes all 15 cases; Node transport/HTTP/startup verification passes all 19 cases.
- Real Chromium with MCP authoring, SQL datasets and semantic views: 52 desktop/narrow cases, 51 passed, one existing narrow-screen author-editor skip, zero failures. Screenshots of the related-dimension explanation and calendar controls were inspected.
- Independent temporary-directory installation of packed CLI/SDK archives passes connection/catalog, dashboard authoring, tenant filtering, CSV and generated-host iframe checks with `browserVerified: true`. These are local archives, not a newly published npm version.
- The upstream CI job also checks SQL validation/identity-bound preview inside its non-root PostgreSQL image, before the existing backup/restore drill. The Trino image continues to verify structured queries without advertising SQL authoring.

Browser calendar CSV checks compare exact instants and complete expected rows while preserving driver representations (`.000Z` versus `+00:00`). They do not change exported values or weaken tenant/DST checks. The former extracted-lookup rejection case now exercises successful related-dimension filtering, lineage, drill, CSV and renewal through the actual PostgreSQL guard.
