# Contributor instructions

Read GOAL.md, docs/ARCHITECTURE.md and docs/CONTRACT.md. Implement original code against the documented interfaces. Preserve third-party licenses. Never send emails on the user's behalf.

Use Node 22+ and npm. Run npm ci and npm run build before tests: package exports resolve compiled JavaScript. Run npm test; the PostgreSQL tests need TEST_DATABASE_URL pointing at a dedicated database initialized from tests/fixture.sql. Never run fixture setup against a production database. Before distribution, run npm run pack:release and npm run test:distribution with that fixture URI.

Keep schema, client, CLI, renderer and data execution boundaries explicit. Credentials must not appear in logs, frontend bundles, prompts or committed files. Structured API/CLI errors should remain actionable without echoing secret input. Do not weaken embed authorization to make a test pass. Add meaningful tests for data/authorization behavior and verify user-facing interactions in a browser.

Update user documentation with interface changes and record incomplete capabilities honestly. Do not describe local tests as remotely executed CI or unpublished archives as a registry release.
