# Registry installation

Version 0.1.2 is published on npm as @flash_board/schema, @flash_board/client, @flash_board/react and @flash_board/cli, with matching public AMD64/ARM64 containers. Packages include GitHub Actions provenance. The CLI executable remains flashboard. Version 0.1.1 archives retain their original @flashboard names; do not mix old and new scoped packages.

## Install without building source

Requires Node 22+, npm and Docker Engine with Compose. Inside your application project:

```sh
npm install @flash_board/schema@0.1.2 @flash_board/client@0.1.2 @flash_board/cli@0.1.2
npx --no-install flashboard deploy analytics-service
cd analytics-service
docker compose pull
docker compose up -d
docker compose ps
```

No source checkout, npm build or docker build is involved. The generated Compose file pins ghcr.io/nexusfox88/flashboard:0.1.2 and stores metadata in a named volume. Generation does not start a service; .env is private and never overwritten. Open http://localhost:4170, and preserve that directory and its keys. For remote access set PUBLIC_APP_URL, EMBED_PARENT_ORIGINS and HTTPS before exposing the service. See the generated README for network and upgrade details.

The base image includes independent PostgreSQL/SQLite/DuckDB drivers. The -trino image adds the existing Trino driver profile; the -native image uses the existing native compatibility adapters. These are delivery profiles, not claims of new connector support. When changing to native, remove UPSTREAM_SCHEMAS and UPSTREAM_TIMEOUT_MS from Compose environment. See [connector coverage](CONNECTORS.md) for supported schemes and evidence. Database localhost refers to the container; source credentials need read-only grants. File-backed sources require explicit mounts.

## Connect your own agent and application

Return to the application project. Provide FLASHBOARD_URL and FLASHBOARD_ADMIN_TOKEN through the coding agent's execution environment, obtaining the admin value privately from analytics-service/.env. Also provide FLASHBOARD_CONNECTION_STRING with your own read-only database identity. Do not paste secrets into prompts or browser code. The CLI does not auto-load .env.

```sh
npx --no-install flashboard doctor
npx --no-install flashboard connectors
npx --no-install flashboard init analytics-host
```

Ask Claude/Codex to read analytics-host/AGENTS.md and authoring/README.md, inspect your actual catalog, register the required reporting and tenant fields, preflight and run a bounded query, then create the dashboard. Configure the host for the returned dashboard ID and an explicit row policy. The starter is loopback-only with no application login: move session issuance behind your existing authenticated backend and derive row restrictions from verified permissions before multi-user deployment.

The generated iframe host reports definition status and per-chart query completion, keeps filters during renewal and clears visible content when access is denied. Verify actual values, filtering, scoped isolation, CSV and renewal in your app. For direct React rendering also install @flash_board/react@0.1.2 and its React peer dependency.

## Publishing and acceptance

The manually dispatched Publish registry distribution workflow requires both existing verification workflows to have succeeded for the exact full source SHA. Image jobs build and test on native AMD64/ARM64 runners before pushing architecture tags; a final job creates multi-platform tags only after every image job succeeds. New GHCR packages may initially be private: publication is incomplete until their owner makes them public and anonymous pulls pass.

npm publication requires ownership of @flash_board and npm trusted publishing configured for .github/workflows/publish.yml, or a valid repository NPM_TOKEN secret with publish access. For a granular token, Packages and scopes must permit publishing @flash_board packages; organization-management permissions alone do not grant package publishing. Unattended token publication also requires the token-specific Bypass two-factor authentication setting. Keep account 2FA enabled. Never place tokens in tracked files or prompts. All four packages use version 0.1.2 and exact internal dependency pins. The npm job publishes in dependency order with provenance.

Verify public registry installation runs on fresh AMD64/ARM64 runners, uses an empty Docker credential directory, installs packages from registry.npmjs.org into a temporary project, generates deployment files and pulls the published image. It does not build Flashboard source. A dedicated read-only PostgreSQL fixture then exercises catalog, dataset/dashboard creation, scoped query, iframe filtering, CSV, notification completion and renewal at desktop/narrow sizes. The source checkout supplies only the verification harness. The github-release mode instead downloads the public 0.1.2 bundle anonymously, verifies its pinned SHA-256, and installs its archives. This must not be reported as npm acceptance.

Publication success can precede public availability while npm performs publish-time scanning. The acceptance workflow waits up to 15 minutes for anonymous package metadata before installing. A timeout is not permission to republish an already accepted version: inspect npm status and retry acceptance instead.

## Verification and migration

[Public npm installation acceptance](https://github.com/NexusFox88/FlashBoard/actions/runs/48526859965) passed on AMD64 and ARM64 using actual registry packages and anonymous image pulls. Each ran a real read-only PostgreSQL workflow, iframe filtering, CSV, session renewal and notifications at desktop and narrow viewports, without building product source.

When upgrading an application from @flashboard archive packages, remove those old scoped dependencies, install matching @flash_board packages, and update application imports to the new scope together. The flashboard executable and HTTP interfaces retain their names. Back up service metadata and keys, upgrade the matching container, and generate any replacement host into a new directory; preserve your own authentication and row-policy integration.
