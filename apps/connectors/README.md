# Upstream connector runtime assessment

Private runtime module with a development probe, not a shipped executor. Uses Apache Superset 6.1.0 unchanged as an installed dependency. Upstream engine specs are not translated into Flashboard adapters. Superset and its dependencies retain their respective licenses and notices in the installed distributions; no upstream code is vendored here.

Use Python 3.12 and uv from the repository root:

```sh
uv venv --python 3.12 .test-runtime/superset-python
uv pip sync --python .test-runtime/superset-python/bin/python apps/connectors/requirements.lock
.test-runtime/superset-python/bin/python apps/connectors/probe.py
```

The probe starts an in-process upstream application context without opening a listener, using temporary configuration and in-memory metadata. It creates only ephemeral SQLite and DuckDB fixtures and disposes their engines. Through the same code path it uses upstream `Database.get_sqla_engine` (including URI validation and engine parameter adjustment), discovers tables/views and columns via the actual upstream engine spec, and executes SQLAlchemy Select objects with bound parameters. It checks an injection-shaped parameter, result truncation and rejection of raw text statements. `runtime.py` owns this shared integration; the probe owns only fixture setup and assertions. Temporary files are removed on exit. Superset startup diagnostics are expected; the final JSON records the probe outcome.

Local verification passed for SQLite, DuckDB and PostgreSQL on 2026-12-09 (macOS ARM64, Python 3.12). This verifies upstream loading and catalog delegation, not product authorization, cancellation, resource bounds, or CLI/iframe integration. The aggregates are SQLAlchemy expressions supplied by the probe, not a completed Flashboard structured-query compiler. Row limits are enforced in SQL and during fetch, but byte limits, transport serialization and deadlines remain outstanding. A SELECT expression can call functions with side effects, so this boundary still requires source-side read-only permissions. Upstream runtime logs are not yet suitable for public diagnostics. Set `TEST_DATABASE_URL` to the dedicated database already initialized using `tests/fixture.sql` to enable the PostgreSQL check. That check only reads the fixture, verifies catalog discovery and the alpha aggregate of 5400, and rejects an injection-shaped tenant value through parameter binding; it never initializes an external database. No claim is made that every upstream engine has its driver installed or has passed integration tests.

Dependency fixes discovered during the assessment: Flask-Caching is pinned to 2.3.1 because its newer memoization API is incompatible with this Superset release; cachetools is explicitly installed because upstream engine discovery imports its AWS IAM engine module. The hashed lock captures the resolved dependency set, including the large upstream application dependency graph. Linux/container verification remains outstanding.

Next: implement the private versioned process boundary and structured query bridge, preserve mandatory signed row policies, enforce deadlines/result bounds and redact diagnostics, then exercise installed CLI → saved dashboard → iframe. This development probe must not be exposed as an HTTP query endpoint.

## Private process boundary (development)

`worker.py` accepts exactly one JSON request on stdin, executes one operation and exits. `transport.mjs` is a Node caller with no shell invocation: credentials are transported in stdin, never argv. Protocol version 1 currently exposes `inventory`, `test`, and `catalog` only. Catalog requests supply an explicit bounded `schemas` array. Inventory distinguishes available upstream classes from installed drivers; neither implies integration certification. Unknown operations and extra request fields are rejected.

The Node transport limits request JSON to 1 MiB and response bytes to 16 MiB plus a newline, drops stderr, checks response envelopes, and exposes only fixed error codes. Its default wall deadline is 30 seconds, configurable up to 120 seconds; timeout or AbortSignal cancellation kills the worker and waits for process closure before rejecting. This kills the local client, not a guaranteed server-side query cancellation. Parent admission control, source resource limits and read-only database permissions are still required. Forced termination may leave the worker's temporary configuration directory; it contains an ephemeral metadata secret but no source credentials. Worker startup is currently per request and incurs upstream initialization overhead.

Run the dedicated tests after installing the locked Python dependencies:

```sh
.test-runtime/superset-python/bin/python apps/connectors/test_worker.py
CONNECTOR_PYTHON="$PWD/.test-runtime/superset-python/bin/python" node --test apps/connectors/test_transport.mjs
```

These tests exercise real worker catalog discovery, inventory, credential-error redaction, malformed requests, deadline/cancellation, failed process startup and oversized transport data. The transport is not yet wired to the Flashboard server. Structured query execution is deliberately not an operation until the compiler and mandatory authorization filters are integrated and tested; do not add a raw SQL escape hatch.

## Structured query compiler (private library)

`query.py` translates validated Flashboard query definitions to SQLAlchemy expressions. Identifiers resolve only through the registered dataset. Root and joined fields have explicit aliases; join keys do not become exposed query fields. Authorization filters are ANDed with ordinary filters and boolean query expressions before aggregation. Conditions on individual metrics cannot replace these restrictions. Ratios and aggregate filters use subsequent projection scopes. SQLAlchemy compiles dialect-specific syntax and binds values; Superset supplies timestamp expressions. This adds no per-engine adapter.

```sh
.test-runtime/superset-python/bin/python apps/connectors/test_query.py
```

The real SQLite/DuckDB test covers mandatory tenant policies with OR conditions, injection-shaped parameters, NULL-aware IN/NOT IN, six aggregate operations, conditional aggregates, ratios including zero denominators, aggregate predicates, explicit NULL ordering, offset/limit, day grouping, composite-key joins and rejection of unregistered fields (including authorization fields). These are local Python-library tests, not server or iframe tests.

The compiler is not exposed through the worker yet. It requires the existing public schema validation before invocation; Python field resolution is an additional check, not a substitute for the complete schema contract. Literal `contains` explicitly raises unsupported pending case/collation equivalence verification. All six grain mappings exist, but only day grouping has been exercised here; timezone and week-boundary equivalence remain to be validated. Wire serialization, schema validation integration and product end-to-end checks remain required before replacing any default executor.
