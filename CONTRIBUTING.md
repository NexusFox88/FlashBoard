# Contributing

Flashboard is a developer preview focused on agent-authored embedded analytics. Read GOAL.md and docs/ARCHITECTURE.md before expanding scope. Keep schema, client, CLI, renderer and query execution independent.

## Development

Use Node 22+ and npm. Run npm ci, npm run build, npm run setup and npm start. For frontend hot reload use npm run dev and set PUBLIC_APP_URL to that renderer origin. Build workspace packages after changing shared code.

Run npm run format:check, npm run build and npm test. The PostgreSQL suites are skipped without TEST_DATABASE_URL; do not describe such a run as full verification. Initialize an isolated database with tests/fixture.sql and grant its test reader SELECT on public.sales and public.time_events. Then run the suite with the reader's URI in TEST_DATABASE_URL. Never apply test fixtures to an existing application database.

Run npm run pack:release and npm run test:distribution to verify real installation archives outside the workspace. The distribution test also needs TEST_DATABASE_URL. The GitHub workflow performs these checks on a disposable PostgreSQL service.

## Changes

Explain the behavior change and evidence in pull requests. Include meaningful tests for query correctness, authorization, persistence or failure handling. Browser verification is needed for interface changes. Update docs/CONTRACT.md for API/schema changes and the packaged agent instructions for CLI workflows.

Do not commit secrets, runtime data, generated archives or node_modules. Preserve third-party notices, including the font OFL. Do not add model SDKs to core execution or introduce untrusted SQL execution. New data adapters must enforce the same row restrictions, read-only behavior, bounds and error redaction as the PostgreSQL implementation.
