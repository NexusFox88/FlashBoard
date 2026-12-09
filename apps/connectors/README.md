# Upstream connector runtime assessment

Opt-in upstream executor with a private worker, standard startup configuration and integration probes. Uses Apache Superset 6.1.0 unchanged as an installed dependency. Upstream engine specs are not translated into Flashboard adapters. Superset and its dependencies retain their respective licenses and notices in the installed distributions; no upstream code is vendored here.

Use Python 3.12 and uv from the repository root:

```sh
uv venv --python 3.12 .test-runtime/superset-python
uv pip sync --python .test-runtime/superset-python/bin/python apps/connectors/requirements.lock
.test-runtime/superset-python/bin/python apps/connectors/probe.py
```

The probe starts an in-process upstream application context without opening a listener, using temporary configuration and in-memory metadata. It creates only ephemeral SQLite and DuckDB fixtures and disposes their engines. Through the same code path it uses upstream `Database.get_sqla_engine` (including URI validation and engine parameter adjustment), discovers tables/views and columns via the actual upstream engine spec, and executes SQLAlchemy Select objects with bound parameters. It checks an injection-shaped parameter, result truncation and rejection of raw text statements. `runtime.py` owns this shared integration; the probe owns only fixture setup and assertions. Temporary files are removed on exit. Superset startup diagnostics are expected; the final JSON records the probe outcome.

Local verification passed for SQLite, DuckDB and PostgreSQL on 2026-12-09 (macOS ARM64, Python 3.12). This verifies upstream loading and catalog delegation, not product authorization, cancellation, resource bounds, or CLI/iframe integration. The aggregates are SQLAlchemy expressions supplied by the probe, not a completed Flashboard structured-query compiler. The probe itself exercises row bounds; the worker/client sections below document serialization, transport byte bounds and deadlines. A SELECT expression can call functions with side effects, so this boundary still requires source-side read-only permissions. Upstream runtime logs are not yet suitable for public diagnostics. Set `TEST_DATABASE_URL` to the dedicated database already initialized using `tests/fixture.sql` to enable the PostgreSQL check. That check only reads the fixture, verifies catalog discovery and the alpha aggregate of 5400, and rejects an injection-shaped tenant value through parameter binding; it never initializes an external database. No claim is made that every upstream engine has its driver installed or has passed integration tests.

Dependency fixes discovered during the assessment: Flask-Caching is pinned to 2.3.1 because its newer memoization API is incompatible with this Superset release; cachetools is explicitly installed because upstream engine discovery imports its AWS IAM engine module. The hashed lock captures the resolved dependency set, including the large upstream application dependency graph. Linux runtime verification passed at the exact commit recorded below; container verification is tracked separately.

The private process boundary, structured query bridge and opt-in server integration are implemented and tested below. Remaining work includes query semantic compatibility, wider connector certification, resource limits and deployment/release readiness. The development probe is not an HTTP query endpoint.

## Private process boundary (development)

`worker.py` accepts exactly one JSON request on stdin, executes one operation and exits. `transport.mjs` is a Node caller with no shell invocation: credentials are transported in stdin, never argv. Protocol version 1 exposes `inventory`, `test`, `catalog` and validated structured `execute`. Catalog requests supply an explicit bounded `schemas` array. Inventory distinguishes available upstream classes from installed drivers; neither implies integration certification. Unknown operations and extra request fields are rejected.

The Node transport limits request JSON to 1 MiB and response bytes to 16 MiB plus a newline, drops stderr, checks response envelopes, and exposes only fixed error codes. Its default wall deadline is 30 seconds, configurable up to 120 seconds; timeout or AbortSignal cancellation kills the worker and waits for process closure before rejecting. This kills the local client, not a guaranteed server-side query cancellation. Parent admission control, source resource limits and read-only database permissions are still required. Forced termination may leave the worker's temporary configuration directory; it contains an ephemeral metadata secret but no source credentials. Worker startup is currently per request and incurs upstream initialization overhead.

Run the dedicated tests after installing the locked Python dependencies:

```sh
.test-runtime/superset-python/bin/python apps/connectors/test_worker.py
CONNECTOR_PYTHON="$PWD/.test-runtime/superset-python/bin/python" node --test apps/connectors/test_transport.mjs
```

These tests exercise real worker catalog discovery, inventory, credential-error redaction, malformed requests, deadline/cancellation, failed process startup and oversized transport data. The transport is not yet wired to the Flashboard server. Structured execution accepts a registered dataset, query and explicit authorization-filter array; it has no raw SQL operation. The trusted server must supply dataset and policy state, not the viewer.

## Structured query compiler (private library)

`query.py` translates validated Flashboard query definitions to SQLAlchemy expressions. Identifiers resolve only through the registered dataset. Root and joined fields have explicit aliases; join keys do not become exposed query fields. Authorization filters are ANDed with ordinary filters and boolean query expressions before aggregation. Conditions on individual metrics cannot replace these restrictions. Ratios and aggregate filters use subsequent projection scopes. SQLAlchemy compiles dialect-specific syntax and binds values; Superset supplies timestamp expressions. This adds no per-engine adapter.

```sh
.test-runtime/superset-python/bin/python apps/connectors/test_query.py
```

The real SQLite/DuckDB test covers mandatory tenant policies with OR conditions, injection-shaped parameters, NULL-aware IN/NOT IN, six aggregate operations, conditional aggregates, ratios including zero denominators, aggregate predicates, explicit NULL ordering, offset/limit, day grouping, composite-key joins and rejection of unregistered fields (including authorization fields). These are local Python-library tests, not server or iframe tests.

The compiler is exposed through the private worker and `client.mjs`. The Node client runs the existing public Zod schemas (including refinements), checks dataset identity and requires explicit authorization filters. The worker checks generated JSON Schema as defense in depth, and the compiler checks registered fields. JSON Schema does not encode all Zod refinements, so private callers must use the Node client; this worker is not a public API. Literal `contains` explicitly raises unsupported pending case/collation equivalence verification. All six grains are now exercised against SQLite/DuckDB UTC wall-clock fixtures and PostgreSQL timestamp-with-time-zone fixtures, including NULL and Sunday/Monday boundaries. Broader backend and explicit connection timezone overrides remain to be validated. Product executor integration and end-to-end checks remain required before replacing any default executor.

## Structured execution over the wire

`client.mjs` validates input before spawning. `execute.schema.json` is generated from the same Zod input definitions; after building the schema package, run `node apps/connectors/generate-schema.mjs` to regenerate, or append `--check` to detect drift. The public server must still enforce dataset ownership and obtain mandatory row policies from authenticated saved state. Supplying an empty policy array is appropriate only when the authenticated server intends unrestricted access.

Results include columns, rows, rowCount and truncated. Integers outside JavaScript's safe range and Decimal values are returned as strings; dates/times are ISO strings without inventing an absent timezone. Nested JSON is bounded to 20 levels. Non-finite numbers, binary values and unknown objects fail with a redacted connector error instead of lossy/coercive stringification. This is a deliberately conservative initial value contract; more driver-specific values require explicit normalization evidence.

```sh
.test-runtime/superset-python/bin/python apps/connectors/test_values.py
CONNECTOR_PYTHON="$PWD/.test-runtime/superset-python/bin/python" \
  TEST_DATABASE_URL='<dedicated fixture URI>' \
  node --test apps/connectors/test_execute.mjs
```

Local Node → worker → upstream PostgreSQL checks passed: alpha sum preserved as Decimal string `5400.00`; an OR expression containing beta still returns only alpha's CN sum `2400.00`; malformed query inputs fail before spawn; direct worker JSON-schema validation rejects raw SQL fields. Scalar normalization tests cover exact large integers/decimals, timestamps and unsafe value rejection. These are transport integration tests, not installed CLI or iframe certification. Response serialization currently bounds the final encoded bytes, not peak worker memory while materializing a database value.

## Opt-in server executor

The built server exports `UpstreamExecutor`, implementing the existing `DataExecutor` interface. A trusted server entry point can pass it to `createServer(config, { executor: new UpstreamExecutor(pythonExecutable, schemas) })`. `pythonExecutable` points to the isolated locked runtime; `schemas` is the explicit discovery scope (default `[null]`, meaning the database default schema). This configuration is independent of the test fixture and contains no model SDK or agent dependency. Connection credentials continue to come from encrypted server metadata.

The executor runs the public query schema, dataset relation checks and registered-field validation during preflight and execution. Unsupported literal search fails preflight with `UNSUPPORTED_QUERY`. The saved-dashboard HTTP layer still supplies mandatory row policies and permitted viewer filters. The default executor remains unchanged while compatibility work is incomplete.

```sh
npm run build
CONNECTOR_PYTHON='/absolute/path/to/isolated/python' \\
  TEST_DATABASE_URL='<dedicated tests/fixture.sql URI>' \\
  node --test apps/connectors/test_http.mjs
```

This test imports the compiled server, creates a real connection/dataset/dashboard, mints a signed embed session and queries it through HTTP. It checks the alpha aggregate, CN viewer filtering, denial of tenant-filter overrides and incorrect Origin, and preflight rejection of unsupported/unregistered fields. It tests the embed API, not browser iframe rendering or installed CLI onboarding.

The base Docker image carries the integration module so the compiled export can load, but does not install Python/Superset. Standard configuration and an explicit upstream image target are described below; the base image does not advertise upstream execution support.

## Standard startup configuration

A custom JavaScript entry point is no longer required. After building the project and installing the locked Python runtime as described above, set these alongside the ordinary server secrets and metadata settings:

```dotenv
DATA_EXECUTOR=upstream
UPSTREAM_PYTHON=/absolute/path/to/isolated/python
UPSTREAM_SCHEMAS=["public"]
UPSTREAM_TIMEOUT_MS=30000
```

Run the ordinary `npm start` (`.env`) or `node apps/server/dist/index.js` (exported environment). `DATA_EXECUTOR` defaults to `native`. Upstream schemas default to `[null]` for the connection's default schema; select schema names appropriate to the source rather than assuming `public` for every database. Timeout is an integer 1–120000 ms. The Python path must be absolute. Nonempty upstream settings in native mode, invalid mode/schema/timeout settings and conflicting injected executors fail startup.

The service probes upstream connector inventory before creating/opening metadata or accepting requests. Missing executables, broken dependencies and runtime startup failures produce a fixed diagnostic without echoing configuration values. This is a runtime health check, not a test of every saved connection or installed driver. Source credentials are supplied later through the ordinary authenticated connection workflow.

The standard compiled entry point has been locally tested in a child process using environment configuration, a temporary metadata directory and a dedicated PostgreSQL fixture: create connection → register dataset → query alpha aggregate `5400.00`. Configuration tests also verify missing-runtime failure before metadata creation and redacted invalid-setting errors. Run `apps/connectors/test_startup.mjs` with the same two test environment variables as the other integration tests.

This is an opt-in preview path. Driver installation and certification for additional backends, container verification and remaining query semantic compatibility work are still required. Browser and installed-CLI evidence is recorded below. The base Docker image does not install the Python environment; setting these variables alone does not add it.

## Installed CLI and generated host verification

Build and pack before running the dedicated upstream distribution check:

```sh
npm run build
node scripts/pack.mjs
CONNECTOR_PYTHON='/absolute/path/to/isolated/python' \\
  TEST_DATABASE_URL='<dedicated tests/fixture.sql URI>' \\
  npm run test:distribution:upstream
```

The verifier first checks release hashes, then installs the actual package archives into a fresh temporary project. Its installed CLI connects to the real source, creates a dataset, checks and creates a dashboard, issues a tenant-scoped session, queries with and without viewer filters, and exports scoped CSV. It also starts the installed CLI's generated host template, checks iframe markup, obtains a session from that host and uses it to execute the saved chart through the upstream runtime. Both service and host use temporary state/random secrets, are shut down and removed afterward; source fixtures are only read. Commands suppress subprocess diagnostics containing potential credentials.

Local PostgreSQL verification passed with alpha total `5400.00`, CN filter total `2400.00`, matching CSV and a working generated-host session. The report explicitly sets `browserVerified: false`: this does not certify browser iframe rendering, interactive layout, or session renewal with the upstream executor. It also does not replace the broader existing native distribution suite, whose literal-search and multi-engine assertions remain intact. Packages are locally packed and installed, not published to npm.

## Real iframe browser verification

The existing Chromium suite can run with upstream execution using:

```sh
CONNECTOR_PYTHON='/absolute/path/to/isolated/python' \\
  TEST_DATABASE_URL='<dedicated tests/fixture.sql URI>' \\
  npm run test:browser:upstream
```

The wrapper explicitly selects upstream mode, the locked Python environment and the `public` fixture schema. Browser fixtures use their own metadata, ports, generated host and temporary secrets. This mode explicitly uses an **equals** market filter because upstream literal `contains` is still unsupported. The default native suite keeps its existing contains filter and assertions; an upstream browser pass must not be cited as literal-search compatibility evidence.

Both desktop (1280×900) and narrow (390×844) Chromium projects check joined saved charts inside a real iframe, viewer filtering, keyboard legend interaction, complete scoped CSV, table paging, automatic/manual renewal, retention of the iframe document and interaction state, successful queries from all three charts with renewed credentials, access revocation, recovery and responsive layout. The browser fixture uses the built CLI to generate its host; the separate distribution verifier installs packed CLI archives. These are complementary checks, not one single installed-package browser scenario. Traces/videos are disabled because requests carry bearer tokens.

Local upstream result (2026-12-09, macOS ARM64, real PostgreSQL fixture): all 8 Chromium checks passed in approximately 1.9 minutes, with no retries. This establishes the scoped browser behaviors above for PostgreSQL through the upstream executor, not equivalent certification for every installed upstream driver or every BI query operation.

## Opt-in container target (under CI verification)

The Dockerfile now defines an explicit upstream target:

```sh
docker build --target upstream -t flashboard-upstream:local .
```

It installs Python 3.12 and the hashed Superset dependency set in `/opt/flashboard-python`, preserves installed dependency notices, and runs the existing server as the non-root `node` user. The target sets `DATA_EXECUTOR=upstream` and `UPSTREAM_PYTHON` automatically. Provide the usual secrets, persistent `/data` volume and an appropriate `UPSTREAM_SCHEMAS` value. Source credentials are registered through the authenticated API/CLI, not baked into the image. Plain `docker build` still selects the native base image.

The dedicated CI builds this target and runs `scripts/verify-upstream-image.mjs` against its disposable PostgreSQL service, checking runtime startup, non-root identity, catalog-backed dataset creation and a real parameterized aggregate. The script uses Linux host networking solely for CI's local database service. No registry image is published by this workflow. A Dockerfile or scheduled CI job is not evidence of a passing image build: consult the exact workflow run before claiming verification.

## Remote Linux evidence

At commit `d2f4bec122f9e0ba80f160740cb72cc6e17be441`, [GitHub Actions run 48223021261](https://github.com/NexusFox88/FlashBoard/actions/runs/48223021261) completed successfully on Ubuntu 24.04 with Node 22 and Python 3.12. The actual job log confirms hashed dependency installation; SQLite/DuckDB/PostgreSQL probes; 2 value tests, 4 worker tests, the cross-engine query suite; 6 transport tests, 3 execution tests, the HTTP integration test and standard-startup test; 6 installed-CLI/host checks; and all 8 desktop/narrow Chromium checks (approximately 2.6 minutes for the browser suite). Node test suites reported zero failures/skips. Browser mode used explicit equals filtering as documented above.

This evidence applies to that commit's runtime and workflow. The Docker target was added in subsequent commit `2db84d5` and is **not** certified by this earlier passing run. Neither this result nor upstream driver inventory proves compatibility with every backend. The product remains a preview with native execution as its default.

## Agent-facing connector discovery

The existing `connectors` and `connections connector ID` CLI commands (and their HTTP/client equivalents) now expose the upstream inventory instead of a generic `custom` descriptor. Entries are grouped by upstream engine. `schemes` contains only URI schemes whose SQLAlchemy dialect and DB-API module loaded in this runtime; this probe makes no source connection. A bare scheme is included only if its default driver loads, separately from explicit `engine+driver` schemes.

Optional `upstream` metadata includes the engine, installed driver names and upstream implementation classes. `verification` is explicitly `not-certified`: availability is not certification of connectivity, SQL semantics, credentials or all BI operations. Engines with no installed scheme remain visible with an empty `schemes` array. `capabilities` stays null pending reliable per-backend capability negotiation; agents must use normal preflight and connection tests. A saved connection whose scheme is unavailable returns an `upstream-unavailable` descriptor without echoing its URI. Native descriptors remain unchanged, and custom executors can optionally implement `list`/`describe` while older custom executors retain the generic fallback.

## Time grouping compatibility

A regression test first reproduced SQLite grouping Sunday and Monday into one Sunday-start week when using Superset's generic WEEK grain. The compiler now prefers Superset's explicit WEEK_STARTING_MONDAY expression when supplied, otherwise it retains the upstream WEEK expression. No engine-specific SQL was copied or added. SQLite and DuckDB pass all six grain boundary checks, NULL grouping and mandatory tenant restrictions; this fallback is not proof of Monday semantics for every other engine.

A real PostgreSQL test also reproduced inherited UTC+8 session behavior. Isolated runtime initialization now sets `TZ=UTC` and libpq's `PGTZ=UTC`, restoring previous environment values on exit. PostgreSQL six-grain worker tests now pass with offset-bearing source timestamps, UTC hour boundaries, Monday weeks, NULL groups and tenant isolation. These environment defaults are not a universal cross-driver timezone API, and connection-level timezone overrides/other drivers require further verification. Do not treat this as configurable reporting-timezone support.

Run `.test-runtime/superset-python/bin/python apps/connectors/test_time.py` plus the documented `test_execute.mjs` checks. The CI workflow includes both.

## Verified container evidence

At commit `2db84d54182609ac23dd84edb29d001123f0ee41`, [run 48223416964](https://github.com/NexusFox88/FlashBoard/actions/runs/48223416964) completed successfully. Its actual job log confirms the upstream Docker target built, started as UID 1000, connected to real PostgreSQL, discovered the dataset and returned the exact aggregate; all 8 subsequent Chromium checks passed (approximately 3.1 minutes). This is Linux CI verification of a locally built image, not a published registry artifact. Later changes require their own CI result.
