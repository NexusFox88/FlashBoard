# Upstream connector reuse direction

The user explicitly corrected the connector expansion strategy: reuse the implementations from mature open-source BI projects and implement a common Flashboard integration layer. Reusing a low-level driver while independently implementing every engine's catalog, SQL dialect and session behavior does not satisfy that direction.

Existing verified native adapters remain usable while the replacement integration is developed. Further per-engine native expansion is out of scope until the common bridge is working. This does not remove tenant filters, query validation, saved dashboard scope or source SELECT-only permissions.

## Initial source inspection

Apache Superset is the first candidate, not yet a completed dependency selection. Inspected upstream master commit `27e627a5d770b3c38892d77e3a3939616bea3446`, specifically `superset/db_engine_specs/base.py`. Its engine specifications are Apache-2.0 licensed and use SQLAlchemy/DB-API drivers. The base class also imports Flask application context, Flask-AppBuilder User, Superset db/config/feature flags, database utilities, SQL parsing, error types, OAuth and network helpers. Copying engine files alone would leave those dependencies unresolved.

Source: https://github.com/apache/superset/blob/27e627a5d770b3c38892d77e3a3939616bea3446/superset/db_engine_specs/base.py

The next implementation should assess running the existing upstream engine-spec runtime in an isolated Python connector process/service, keeping the Flashboard API, metadata and renderer independent of its framework. Do not solve dependency coupling by rewriting each upstream engine specification into TypeScript or replacing its behavior with stubs. Pin the selected upstream release/source, preserve LICENSE/NOTICE and distinguish original bridge code from vendor code.

## Common integration responsibilities

Flashboard remains responsible for authenticated authoring, registered datasets and relations, structured query validation, signed viewer restrictions, saved dashboards and rendering. The bridge must expose connector inventory/capabilities, connection validation, catalog discovery and bounded query execution through one versioned contract. Driver installation and engine-specific metadata/dialect/session behavior should come from the upstream ecosystem. Credentials stay server-side and must not enter browser code, agent prompts or public diagnostics.

The execution boundary must continue to enforce the conjunction of saved queries, signed row policies and exposed viewer filters. The connector runtime is trusted backend code, not a viewer-controlled plugin or raw SQL API. Result normalization, cancellation, bounded resources and error redaction are integration requirements to test; they cannot be assumed merely because upstream code was copied.

## Acceptance evidence

A successful bridge must load multiple different upstream connectors without adding an engine-specific Flashboard implementation for each; discover their actual catalogs; execute the same scoped BI workload; and complete installed CLI → dashboard → iframe integration. Keep upstream availability, driver installation and actual tested support as separate facts. Missing cloud credentials may prevent certification of individual backends, but should not cause the integration architecture to revert to writing connectors one by one.

The opt-in integration now lives in `apps/connectors` and the server's `UpstreamExecutor`: pinned Superset 6.1.0, hashed dependencies, upstream Database/engine-spec delegation, structured SQLAlchemy compilation, a bounded private process transport and standard environment configuration. PostgreSQL authorization, installed CLI/host and real iframe workflows have passed local and remote Linux verification; SQLite/DuckDB probes and shared query checks also passed. See `apps/connectors/README.md` for exact commits, runs and scope. Remaining gaps include literal contains, time-grain/timezone equivalence, wider backend certification, peak worker resource bounds and container/release validation. Native adapters remain the default during migration; no production-wide or all-connectors completion claim is made.
