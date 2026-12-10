# Install the Flashboard developer-preview packages

This directory is an archive distribution. Version 0.1.2 is also available directly from npm under @flash_board; use the registry installation guide for the simplest setup. It contains four matching package archives, manifest.json, SHA256SUMS and two verification scripts. You need Node 22+ and npm; the verifier itself has no dependencies. The API/renderer service is deployed separately. Version 0.1.2 has public container images; see https://github.com/NexusFox88/FlashBoard/blob/main/docs/REGISTRY_INSTALL.md for installation without building source. The source deployment below is optional. These packages do not start that service.

## Verify the received files

Obtain the whole directory from a trusted maintainer or your own source build. In this directory run:

```sh
node verify-release.mjs .
```

Success prints JSON with verified=true, version and the four package filenames. New CI bundles also include sourceCommit; compare it with the workflow run and retain it for issue reports. Local/older bundles may omit it. This source label is not signed provenance. A nonzero exit and RELEASE_INVALID means stop: obtain a complete matching bundle before installing. The command checks archive sizes and hashes against the manifest and checksum list, rejects archive symlinks, and does not execute the archives. It does not verify publisher identity or the verification scripts themselves. The scripts and this README are not hashed in the manifest. Do not execute scripts received from an untrusted source.

## Deploy the matching service

Skip service creation if your operator has already supplied a matching Flashboard API URL and credentials. The four archives contain integration packages, not a service image. Package version alone is insufficient to identify a preview build: multiple commits can share version 0.1.0.

For a CI bundle, copy the full sourceCommit from the successful verifier output and compare it with the trusted workflow run. The optional SOURCE.json receipt produced by fetch-preview.mjs records the two verification run URLs; it is not an attestation. Obtain that exact source revision in a new checkout:

```sh
git clone https://github.com/NexusFox88/FlashBoard.git flashboard-service
cd flashboard-service
# Replace SOURCE_COMMIT with the verified full 40-character commit SHA.
git checkout --detach SOURCE_COMMIT
git rev-parse HEAD
```

Check that the printed HEAD exactly equals the bundle's sourceCommit. If checkout cannot find the commit, stop and obtain the matching revision from the maintainer; do not silently deploy main or the latest branch. Local/older bundles without sourceCommit need an independently recorded source revision from their producer. A package checksum does not establish the service revision.

For a new instance, install Docker with Compose and Node 22+, then run from that checkout:

```sh
node scripts/setup.mjs
docker compose -f compose.yaml -f compose.connectors.yaml up --build -d
docker compose -f compose.yaml -f compose.connectors.yaml ps
```

The service and renderer are at http://localhost:4170 for local use. The base profile includes PostgreSQL, SQLite and DuckDB drivers; consult docs/CONNECTORS.md in that exact checkout for other supported configurations. Sources must be reachable from the container; localhost in a connection string points at the container, not your laptop. SQLite/DuckDB files require explicit mounts. For a remote deployment, configure HTTPS, PUBLIC_APP_URL, allowed parent origins, persistence and the database network before embedding. Follow docs/DEPLOYMENT.md from the matching checkout for those settings and backup/restore commands. This package README is a handoff into that deployment guide, not a replacement for it.

Setup creates a private .env once. Preserve its CONNECTION_KEY together with the instance metadata; do not generate replacement secrets for an existing deployment. Keep the same Compose file pair and driver profile for later start/stop/backup operations. Existing operators should follow the deployment guide's upgrade and rollback checklist, preserving their instance configuration and storage rather than running this fresh-instance procedure.

After the service is running, install the CLI below, provide its environment variables, and run doctor. A successful doctor confirms the service's API shapes and reachability; it does not certify a database, compare build commits, or validate iframe origins. Finish the real connection/query/embedding checks below before declaring the installation usable.

## Install in your application

Use the exact filenames from the verified manifest. For version 0.1.2, from your application's Node project:

```sh
npm install /path/to/release/flash_board-schema-0.1.2.tgz /path/to/release/flash_board-client-0.1.2.tgz /path/to/release/flash_board-cli-0.1.2.tgz
npx --no-install flashboard help
npx --no-install flashboard init analytics-host
```

Replace /path/to/release with the actual directory, quoting paths containing spaces. Replace the version in all filenames if your manifest has a different version. Install matching schema/client/CLI archives together; do not use a wildcard that might include older archives. npm may need network access for external dependencies. Keep the archives available at their recorded paths for subsequent npm ci, or distribute them at stable paths within your application's build inputs. Commit the dependency and lockfile changes according to your project's policy.

For direct React rendering, also install the matching flash_board-react-VERSION.tgz archive and satisfy its React peer dependencies. An iframe host needs no React dependency.

## Connect your coding agent

Provide FLASHBOARD_URL and FLASHBOARD_ADMIN_TOKEN through the agent's execution environment. For connecting a new source also provide FLASHBOARD_CONNECTION_STRING using a dedicated read-only database login. Do not put credentials in prompts, tracked files or browser variables. The CLI does not auto-load .env files.

```sh
npx --no-install flashboard doctor
npx --no-install flashboard connectors
```

Ask your Claude/Codex to read analytics-host/AGENTS.md and authoring/README.md, inspect the actual catalog, adapt the four JSON examples, verify a bounded query, create the dashboard, then integrate it using your application's authenticated tenant policy. Read analytics-host/README.md to configure and run the local iframe host. Existing target directories are never overwritten by init.

Save resource IDs from responses. For partial connection setup, follow the structured error's resume steps rather than creating duplicate connections. Verify real chart values, filtering, scoped access, CSV export and session renewal. Keep returned embed URLs private: they contain temporary bearer credentials.

## Upgrade an existing integration

Verify a new complete bundle, install all used Flashboard packages at its matching version together, and review the resulting lockfile. Test against your deployed service before rollout. init creates a new directory; it does not migrate an existing host. Generate a separate temporary host and review changes before adapting your authenticated session handler. Preserve application-specific authentication and row policies. This preview does not promise compatibility across arbitrary service/package versions; use a matching source release when possible.
