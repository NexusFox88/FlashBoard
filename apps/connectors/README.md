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
