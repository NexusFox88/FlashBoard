# Contributing

Flashboard is a developer preview focused on agent-authored embedded analytics. Read [the product direction](GOAL.md) and [architecture](docs/ARCHITECTURE.md) before expanding scope. Current priority is the complete deployment → agent authoring → embedded dashboard workflow, documentation and release delivery; additional connector coverage is deferred. Keep schema, client, CLI, renderer and query execution independent.

## Development

Use Node 22+ and npm. Run npm ci, npm run build, npm run setup and npm start. For frontend hot reload use npm run dev and set PUBLIC_APP_URL to that renderer origin. Build workspace packages after changing shared code.

Run npm run format:check, npm run build, npm run docs:check and npm test. The PostgreSQL suites are skipped without TEST_DATABASE_URL; do not describe such a run as full verification. Use the isolated fixture setup in [the testing guide](docs/TESTING.md) and the selected workflow. Never apply test fixtures to an existing application database. Use a dedicated read-only test identity and provide its URI through the execution environment.

Run npm run pack:release and npm run test:distribution to verify real installation archives outside the workspace. The distribution test also needs TEST_DATABASE_URL. The GitHub workflow performs these checks on a disposable PostgreSQL service.

## Changes

Explain the behavior change and evidence in pull requests. Include meaningful tests for query correctness, authorization, persistence or failure handling. Browser verification is needed for interface changes. Update docs/CONTRACT.md for API/schema changes and the packaged agent instructions for CLI workflows.

Do not commit secrets, runtime data, generated archives or node_modules. Preserve third-party notices, including the font OFL. Do not add model SDKs to core execution or introduce untrusted SQL execution. Changes at the execution boundary must preserve row restrictions, read-only behavior, bounds and error redaction across the affected supported backends. Reuse the independent connector integration; do not introduce a new per-engine implementation as the default approach.

## Reporting and reviewing

Start with [troubleshooting](docs/TROUBLESHOOTING.md). Use the bug-report template to identify the failing workflow stage, source/package versions, selected runtime, fixed error code and a minimal synthetic reproduction. A full agent transcript or database dump is rarely useful and may disclose secrets. Use [security guidance](SECURITY.md) for suspected vulnerabilities.

Workflow requests should describe the user outcome and acceptance evidence before proposing implementation. Keep model execution in the user's agent and authentication in the user's application. Contributions to deployment instructions, generated-host onboarding, examples and recovery procedures are welcome.

Before changing generated-host instructions, run the installed-package workflow: source-only checks do not establish what recipients receive. Update README and docs when setup behavior changes, and keep the canonical authoring examples in examples/workflow; the build copies these into the CLI archive. For release recipients, preserve the verification companions and standalone installation guide produced by the packer.

PR descriptions should state the problem, resulting behavior, actual verification and any migration requirement. Do not describe skipped engine tests as passing, a local archive as a public release or a newly declared CI step as executed evidence. Keep unrelated cleanup in separate changes. Third-party source retains its licenses and provenance.
