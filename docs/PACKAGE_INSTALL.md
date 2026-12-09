# Install the Flashboard developer-preview packages

This directory is a local package distribution, not a published npm release. It contains four matching package archives, manifest.json, SHA256SUMS and two verification scripts. You need Node 22+ and npm; the verifier itself has no dependencies. The API/renderer service is deployed separately from source. These packages do not start that service.

## Verify the received files

Obtain the whole directory from a trusted maintainer or your own source build. In this directory run:

```sh
node verify-release.mjs .
```

Success prints JSON with verified=true, version and the four package filenames. New CI bundles also include sourceCommit; compare it with the workflow run and retain it for issue reports. Local/older bundles may omit it. This source label is not signed provenance. A nonzero exit and RELEASE_INVALID means stop: obtain a complete matching bundle before installing. The command checks archive sizes and hashes against the manifest and checksum list, rejects archive symlinks, and does not execute the archives. It does not verify publisher identity or the verification scripts themselves. The scripts and this README are not hashed in the manifest. Do not execute scripts received from an untrusted source.

## Install in your application

Use the exact filenames from the verified manifest. For version 0.1.0, from your application's Node project:

```sh
npm install /path/to/release/flashboard-schema-0.1.0.tgz /path/to/release/flashboard-client-0.1.0.tgz /path/to/release/flashboard-cli-0.1.0.tgz
npx --no-install flashboard help
npx --no-install flashboard init analytics-host
```

Replace /path/to/release with the actual directory, quoting paths containing spaces. Replace the version in all filenames if your manifest has a different version. Install matching schema/client/CLI archives together; do not use a wildcard that might include older archives. npm may need network access for external dependencies. Keep the archives available at their recorded paths for subsequent npm ci, or distribute them at stable paths within your application's build inputs. Commit the dependency and lockfile changes according to your project's policy.

For direct React rendering, also install the matching flashboard-react-VERSION.tgz archive and satisfy its React peer dependencies. An iframe host needs no React dependency.

## Connect your coding agent

Provide FLASHBOARD_URL and FLASHBOARD_ADMIN_TOKEN through the agent's execution environment. For connecting a new source also provide FLASHBOARD_CONNECTION_STRING using a dedicated read-only database login. Do not put credentials in prompts, tracked files or browser variables. The CLI does not auto-load .env files.

```sh
npx --no-install flashboard health
npx --no-install flashboard connectors
```

Ask your Claude/Codex to read analytics-host/AGENTS.md and authoring/README.md, inspect the actual catalog, adapt the four JSON examples, verify a bounded query, create the dashboard, then integrate it using your application's authenticated tenant policy. Read analytics-host/README.md to configure and run the local iframe host. Existing target directories are never overwritten by init.

Save resource IDs from responses. For partial connection setup, follow the structured error's resume steps rather than creating duplicate connections. Verify real chart values, filtering, scoped access, CSV export and session renewal. Keep returned embed URLs private: they contain temporary bearer credentials.

## Upgrade an existing integration

Verify a new complete bundle, install all used Flashboard packages at its matching version together, and review the resulting lockfile. Test against your deployed service before rollout. init creates a new directory; it does not migrate an existing host. Generate a separate temporary host and review changes before adapting your authenticated session handler. Preserve application-specific authentication and row policies. This preview does not promise compatibility across arbitrary service/package versions; use a matching source release when possible.
