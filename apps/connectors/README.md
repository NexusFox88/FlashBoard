# Independent database connector package

Flashboard carries locally extracted Apache-2.0 connector source in `vendor/engine_specs`. It does **not** install, import, start, download or update the Superset application. Build and runtime use this repository plus ordinary SQLAlchemy, DB-API drivers and JSON Schema dependencies. There is no Flask application context, Superset metadata database, authentication system, cache, scheduler or remote source checkout.

## Source and extraction boundary

The local copy contains 84 engine specifications, their inherited time-grain/type-format definitions, the timestamp expression compiler, base catalog/connection helpers, and 142 portable engine hooks. `vendor/PROVENANCE.json` records source version 6.1.0, original paths, SHA-256 values and the methods copied or excluded. `vendor/LICENSE.txt`, `vendor/NOTICE` and file headers preserve the required upstream attribution. These are legal/provenance records, not an application dependency or an automatic update mechanism. Non-executable source snapshots for the remaining hooks are retained in `vendor/review` so further extraction can be completed offline; they are not loaded by the runtime.

The source was flattened into independent modules: UI parameter forms, OAuth flows, application configuration and metadata-model imports were excluded. Driver selection, bounded process communication, query authorization, result serialization and deployment belong to Flashboard. SQLAlchemy dialect and DB-API packages continue to supply maintained database connectivity; no database protocol is reimplemented here.

Four hooks involving application OAuth, BigQuery catalog discovery or complex type expansion still require review. Hive-family and Presto view discovery now use a local scoped connection interface with deterministic cursor/connection cleanup; contract tests cover schema quoting and bound parameters, but do not certify those backends against real servers. They are enumerated per class in the manifest and `extractionGaps` discovery metadata; those hook calls fail explicitly, never silently fall back to a different implementation. In particular, a copied engine specification is not a claim that every operation for that backend is production-ready. All 84 modules import without the originating application. PostgreSQL, SQLite and DuckDB have real integration checks; additional engines need drivers and integration certification.

## Install and run

```sh
uv venv --python 3.12 .test-runtime/connectors-independent
uv pip sync --python .test-runtime/connectors-independent/bin/python apps/connectors/requirements.lock
npm run build
```

Set ordinary server secrets and metadata settings, then choose the local connector executor:

```dotenv
DATA_EXECUTOR=upstream
UPSTREAM_PYTHON=/absolute/path/to/isolated/python
UPSTREAM_SCHEMAS=["public"]
UPSTREAM_TIMEOUT_MS=30000
```

The existing `upstream` setting and `UpstreamExecutor` class name are retained for configuration/API compatibility; they now refer to the **local extracted code**. They do not load another BI product. Schemas default to `[null]` (the source's default), not necessarily `public`. Startup probes installed dialects before creating metadata. Run `npm start` for `.env` or `node apps/server/dist/index.js` for exported environment.

The `upstream` Docker target installs only the independent locked dependency set:

```sh
docker build --target upstream -t flashboard-connectors:local .
```

Provide normal secrets, persistent `/data` and appropriate schema configuration. The target uses UID 1000; the default native image remains unchanged. Historical CI for the full application runtime does not certify this extracted implementation: use new CI evidence for this revision.

## Runtime contracts

`worker.py` accepts one versioned JSON request on stdin and exits. The private operations are inventory, connection test, catalog and structured execute. Credentials do not enter argv or browser code. The Node client uses the shared Zod contract, and the worker uses generated JSON Schema as an additional check. The trusted server supplies registered datasets and mandatory row policies; callers must not substitute viewer input for that state.

The transport bounds request bytes (1 MiB), response bytes (16 MiB), and wall time; cancellation kills and reaps the local worker. That does not guarantee immediate cancellation on every database server. Source-side SELECT-only grants and query/resource limits remain necessary. Decimal and unsafe integers serialize as strings, dates/times as ISO strings, binary values use Base64 text, and unsupported/non-finite values fail without leaking driver objects. Peak memory while a driver materializes a large field remains a limitation.

Local time-grain expressions prefer the copied explicit Monday-start definition. The isolated process sets TZ/PGTZ to UTC; other drivers and connection-level timezone overrides need separate verification. Literal `contains` uses bound, case-sensitive substring-position expressions for PostgreSQL, SQLite, DuckDB and Trino; `%`, `_` and backslashes are ordinary characters. Other backends reject this operation before starting query execution. Query preflight checks structure without a database connection and does not promise per-backend operation support. Schemas and types are inspected through local connector hooks; raw SQL is not a public operation.

The existing `connectors` and `connections connector ID` commands report local implementation classes, installed driver names and loadable URI schemes. Availability is explicitly `not-certified`; capabilities remain null until per-backend negotiation is verified. Empty schemes mean no installed route selects that entry. A driver installed for another implementation of the same engine is not advertised as usable by this implementation. `extractionGaps` identifies unresolved copied hooks. The optional `upstream.routes` list maps each installed URI scheme to its driver, selected local implementation and that implementation's extraction gaps. Selection uses the same function as actual connections. `implementations` and the aggregate `extractionGaps` still describe the whole copied engine family; agents should inspect the matching route for a particular URI scheme. Route availability is not a connectivity test or certification. Older custom executors retain the generic descriptor fallback.

## Verification

```sh
.test-runtime/connectors-independent/bin/python apps/connectors/test_detached.py
.test-runtime/connectors-independent/bin/python apps/connectors/test_catalog_bridge.py
.test-runtime/connectors-independent/bin/python apps/connectors/test_worker.py
.test-runtime/connectors-independent/bin/python apps/connectors/test_query.py
.test-runtime/connectors-independent/bin/python apps/connectors/test_time.py
.test-runtime/connectors-independent/bin/python apps/connectors/test_values.py
```

`test_detached.py` requires Superset, Flask and Flask-AppBuilder to be absent and scans Python imports for forbidden application dependencies. It checks local provenance and driver selection. The query tests exercise real SQLite/DuckDB catalog, authorization conjunctions, aggregates, joins, NULL behavior, pagination and six time grains.

For dedicated PostgreSQL fixtures, set `CONNECTOR_PYTHON` to the new isolated interpreter and `TEST_DATABASE_URL` to a SELECT-only database initialized with `tests/fixture.sql`, then run:

```sh
node --test apps/connectors/test_execute.mjs
node --test apps/connectors/test_http.mjs
node --test apps/connectors/test_startup.mjs
node scripts/pack.mjs
npm run test:distribution:upstream
npm run test:browser:upstream
```

Browser tests exercise literal contains filtering on the verified fixture paths. They cover desktop/narrow iframe rendering, filtering, paging, CSV, legend interaction, renewal, revocation/recovery and layouts. Packed CLI tests install archives into a fresh project and run its generated host. Check the [connector matrix](../../docs/CONNECTORS.md) for coverage by engine and the [installation guide](../../docs/REGISTRY_INSTALL.md) for published packages and images.

## Optional Trino profile

`requirements-trino.lock` includes the base dependency set plus the standalone Trino SQLAlchemy driver. Install it into a separate Python 3.12 environment with `pip install --require-hashes -r apps/connectors/requirements-trino.lock` and point `UPSTREAM_PYTHON` there. It does not install a BI application.

The extracted Trino column hook preserves native types, falls back to quoted SHOW COLUMNS for empty-table reflection, and retains optional recursive named ROW expansion. Dots/quotes inside nested identifiers retain their field boundaries. The public Flashboard catalog currently exposes physical top-level columns; nested `query_as` metadata is internal and is not yet a public structured-query feature. ARRAY/MAP fields are not recursively expanded.

Run `test_trino_catalog.py` with this profile for driver-type and cleanup tests. CI additionally starts the existing isolated Trino fixture and runs `probe_trino.py` with a required SELECT-only `TEST_TRINO_URL`; do not infer live certification from the offline tests alone.

The shared HTTP embedding test accepts `TEST_CONNECTOR_BACKEND=trino` with `TEST_TRINO_URL` and `CONNECTOR_PYTHON`. It uses the same connection/dataset/dashboard/session API and authorization assertions as PostgreSQL. This is server/API coverage; it does not replace installed-CLI or browser verification for a new backend.

Installed-package verification also shares the fixture selection. With the isolated Trino fixture running and packages built/packed, run:

```sh
CONNECTOR_PYTHON=/absolute/path/to/trino/python \
TEST_CONNECTOR_BACKEND=trino \
TEST_TRINO_URL=trino://fixture_reader@127.0.0.1:8080/flashboard_fixture/default \
VERIFY_CONNECTOR_BROWSER=1 npm run test:distribution:upstream
```

Install the project's Playwright Chromium first (`npx playwright install chromium`). This installs the packed CLI into a fresh temporary project, creates its dataset/dashboard through the CLI, generates and starts the ordinary host template, and opens its real iframe at desktop and narrow widths. Browser assertions cover scoped totals, partial-text filtering, clearing filters, CSV downloads and absence of credentials/admin tokens in rendered documents. All test server origins use temporary local ports. The browser option is explicit; without it the report remains `browserVerified: false`. This fixture verification does not provide live user authentication for production hosts or certify every Trino operation.

## Setup diagnostics

Connection test, catalog and query operations distinguish `CONNECTOR_NOT_FOUND` (no locally extracted implementation for the backend) from `DRIVER_UNAVAILABLE` (the SQLAlchemy dialect/DB-API driver cannot be imported). The API returns fixed instructions to inspect `connectors` or install a compatible driver profile in the isolated Python environment and restart. It does not return dependency exception messages, module paths, URLs, usernames or passwords. Other database/driver failures retain the existing generic error behavior; these two codes do not diagnose authentication or network availability. The CLI's incomplete connection-setup response retains the API code in `cause` so agents can resume the saved connection after fixing installation.

Known worker timeout, cancellation and output-limit errors preserve the existing API reasons `timeout`, `cancelled` and `resource_limit`. These are non-retryable diagnostics; the service does not silently resubmit an expensive query. The output-limit test uses a real 17 MiB SQLite field, but this is not evidence of a peak-memory bound: the driver can still materialize a large field before the response check.

Response encoding now uses a byte-limited buffer and chunked string/key escaping, preserving the compact wire format. It stops at the output limit before allocating a complete oversized JSON string and emits no partial response. `test_response_encoding.py` covers exact byte limits, Unicode/escape equivalence, invalid values and encoder-only allocation for an oversized string. Driver and normalization allocations remain separate limitations.

Binary `bytes`, `bytearray` and `memoryview` results normalize to standard padded Base64 strings, including empty and non-UTF-8 values. They are not decoded as text or embedded as executable content. Catalog type information identifies the source column type; the result has no new tagged-object format. Raw bytes can be recovered by Base64 decoding. Driver tests cover SQLite, DuckDB and PostgreSQL locally, with Trino included in the independent CI profile. Normalization can still allocate a complete Base64 string before the bounded response encoder runs.
