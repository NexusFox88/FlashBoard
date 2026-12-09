# Local connector source reuse

Flashboard reuses locally copied Apache-2.0 connector code; it does not depend on the Superset application, image, metadata database or repository at build/runtime. The previous full-application runtime experiment has been replaced following the user's explicit source-extraction instruction.

`apps/connectors/vendor/engine_specs` contains 84 engine specifications, their resolved inherited time-grain definitions, a local timestamp compiler, catalog helpers and 142 portable hook implementations. Required attribution is preserved in LICENSE/NOTICE and file headers. `vendor/PROVENANCE.json` records source paths, release version, source hashes, local hashes and extraction gaps. There is no automatic upstream synchronization or source fetch.

SQLAlchemy and DB-API/dialect packages provide database connectivity independently. Flashboard owns structured query validation, saved datasets/relationships, mandatory signed filters, result normalization, resource boundaries, agent API/CLI and embedded rendering. New backend work should add maintained driver packages and verify their behavior, not rebuild database protocols or import another BI application.

Four special hooks remain explicit gaps for OAuth, BigQuery catalog discovery and complex column expansion. SingleStore connection setup no longer requires application configuration; explicit driver connection attributes are preserved. They must not silently fall back or be represented as certified functionality. Driver discovery exposes these gaps separately from installed schemes. Existing native adapters remain available during migration.

The clean isolated environment has no Superset or Flask installed. Detached-import tests, real SQLite/DuckDB/PostgreSQL checks and the existing server/CLI/browser suites validate the replacement. See `apps/connectors/README.md` for commands and precise scope. Historical full-runtime CI evidence is not certification of this extraction; the new revision requires its own Linux/container checks.
