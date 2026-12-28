# Registry publishing

Maintainer reference for publishing packages and containers. For user installation, see [install the service](REGISTRY_INSTALL.md).

## Verify what consumers receive

Resolve an exact version from the public registry in an empty directory. Inspect package entry points from that installation and confirm the service image digest against [the published downloads](RELEASING.md). A workspace build can resolve local files missing from an npm tarball. Run the [standalone project](AGENT_EMBEDDING.md) separately to test the client and service together.

## Publishing and acceptance

The manually dispatched Publish registry distribution workflow requires independent-distribution, connector-runtime, documentation and embedded-onboarding verification to have succeeded for the exact full source SHA. Image jobs build and test on native AMD64/ARM64 runners before pushing architecture tags; a final job creates multi-platform tags only after every image job succeeds. New GHCR packages may initially be private: publication is incomplete until their owner makes them public and anonymous pulls pass.

npm publication requires ownership of @flash_board and npm trusted publishing configured for .github/workflows/publish.yml, or a valid repository NPM_TOKEN secret with publish access. For a granular token, Packages and scopes must permit publishing @flash_board packages; organization-management permissions alone do not grant package publishing. Unattended token publication also requires the token-specific Bypass two-factor authentication setting. Keep account 2FA enabled. Never place tokens in tracked files or prompts. All four packages use version 0.8.1 and exact internal dependency pins. The npm job publishes in dependency order with provenance.

Verify public registry installation runs on fresh AMD64/ARM64 runners, uses an empty Docker credential directory, installs packages from registry.npmjs.org into a temporary project, generates deployment files and pulls the published image. It does not build Flashboard source. A dedicated read-only PostgreSQL fixture then exercises catalog, CLI SQL validation/preview with signed identity parameters, saved SQL datasets, enforced semantic grain, dashboard creation, two-tenant isolation, iframe filtering, CSV, notification completion and renewal at desktop/narrow sizes. The PostgreSQL run also checks a signed draft in a second iframe, both comparison periods, scoped CSV, rejection of the preview after publication and the restored KPI after rollback. Each public run resolves the versioned tag to its manifest digest before pulling. `TEST_REQUIRE_PUBLIC=1` rejects local service and archive overrides; the receipt records the pulled image digest and exact source revision. The source checkout supplies only the verification harness. For manual archive installation, follow the release download instructions and verify the pinned SHA-256. Archive installation is distinct from npm registry acceptance.

Publication success can precede public availability while npm performs publish-time scanning. The acceptance workflow waits up to 15 minutes for anonymous package metadata before installing. A timeout is not permission to republish an already accepted version: inspect npm status and retry acceptance instead.

For 0.8.1, run the public checks on the exact source commit for base PostgreSQL, native PostgreSQL and the native SQLite tutorial. On both architectures the tutorial reuses the same registry-installed CLI and anonymously pulled digest for OIDC and `demo-controls`. [Collect release attachments](RELEASING.md#collect-release-attachments) before the workflow artifacts expire. Retain the reports with the four package integrity values, source commit, architecture, digest, query counts and permission checks. Also repeat the pinned 0.2.2 baseline to verify the older renderer.

For 0.8.1, verify the PostgreSQL receipts also contain `orderReturn` for 1340 and 390 pixels. Reject any missing or unfiltered restore, cross-user read or query after a grant downgrade.

The base PostgreSQL workflow also pulls the public Trino image and checks that a restricted reader can query the fixture, cannot write to it and receives only scoped dashboard rows. For 0.8.1, use the current verification scripts to check [the installation run](https://github.com/NexusFox88/FlashBoard/actions/runs/51971171130). Its [test harness revision](https://github.com/NexusFox88/FlashBoard/compare/a677ce1aea3d2cbfa8f40c6d483768236b9c3f1e...4144d140b20e232d806180df0884bb1ec283a580) separates the injected test executor from the container default. The published build revision remains the same on both platforms. The verifier checks both identifiers and the downloaded image digests.

## Verify public availability

A successful npm upload can precede public CDN availability. `node scripts/wait-registry.mjs` waits for all four package versions, downloads each public tarball and checks its SHA-512 integrity against registry metadata. The public installation verifier prefers fresh metadata and reports only a safe npm error code when installation fails. Do not republish an existing version to work around a propagation delay.

Publication requires successful independent, connector-runtime, documentation and embedded-onboarding CI for the exact source commit. After publishing, dispatch `registry-acceptance.yml` with `profile=native, source=tutorial-sqlite` for the full demo/OIDC browser journey and both `profile=base, source=postgres` and `profile=native, source=postgres` for PostgreSQL integration. All three run on AMD64 and ARM64.

## Publish MCP metadata after npm

Update server.json and the CLI mcpName together. Use the same GitHub owner, scoped npm identifier and immutable release version. Verify the npm record and run the official publisher's `validate server.json` command. Dispatch Publish registry distribution on the verified release branch with the matching full SHA, containers and npm disabled, and mcp enabled. The separate MCP job verifies the package identity and uses GitHub OIDC. It requires the selected branch tip to equal the supplied SHA. The npm and container jobs use a separate dispatch.

Check the [registry record](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.NexusFox88%2Fflashboard/versions/latest) against the npm package, transport, version and positional argument. Connect a fresh MCP client to the public CLI and a matching service, list the tools and verify a filtered query. Do not publish local credentials or private environment paths.
