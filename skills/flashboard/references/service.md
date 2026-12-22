# Service and private configuration

Use an existing instance if FLASHBOARD_URL and an admin credential are already configured. The runner resolves the installed @flash_board/cli from the current application directory.

For an explicitly requested synthetic first experience, use `npx --yes @flash_board/cli@0.4.0 demo <new-directory>` (Node 22.20+). It configures the service, sample source and host automatically. Start the host with `npm start`, and install the CLI in the generated root directory before using this Skill runner there. Its `.flashboard.env` already contains the private service connection. Do not follow the manual deployment steps below for that sample.

Only provision a new local instance when requested. Use Node 22+ and an already running Docker Engine with Compose. Work in a fresh project directory with no existing service or Compose project of the same name. Check for conflicts first. These steps pull an image and create a persistent local service and data volume.

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.4.0
npx --no-install flashboard deploy analytics-service
```

Before starting containers, identify the source engine and read the bundled [database recipes](data-sources.md). Those recipes require the native profile: in the generated analytics-service/compose.yaml set image to ghcr.io/nexusfox88/flashboard:0.4.0-native and remove UPSTREAM_SCHEMAS and UPSTREAM_TIMEOUT_MS. Preserve every other setting. If using the default extracted profile instead, use its connector-specific configuration from [deployment profiles](https://flashboard.mintlify.app/deployment), not the native recipes. Do not switch an existing service's profile to follow a new-service example.

For SQLite or DuckDB, add the read-only source mount described in the recipe before starting. Then run:

```sh
docker compose --project-directory analytics-service config --quiet
docker compose --project-directory analytics-service pull
docker compose --project-directory analytics-service up -d
```

Use `config --quiet`: the full rendered Compose configuration includes private instance keys. Once ready, run doctor and connectors through the runner and confirm the selected engine is present before registering a connection.

Leave existing deployments and system services untouched. Preserve the private configuration and metadata volume. Deleting either can cause permanent loss of access or data. Stop on a conflict and report the resource name only.

The runner reads analytics-service/.env by default and maps its ADMIN_TOKEN to FLASHBOARD_ADMIN_TOKEN. The default service URL is http://localhost:4170. Run doctor to check readiness; if still starting, inspect compose ps and retry a bounded number of times. If using a remote instance or changed port, set FLASHBOARD_URL explicitly.

For source credentials or an existing remote service, have the user populate .flashboard.env in their application project, or supply the variables through the agent's execution environment:

```dotenv
FLASHBOARD_URL=http://localhost:4170
# Omit this when the runner can use analytics-service/.env.
FLASHBOARD_ADMIN_TOKEN=your-existing-instance-admin-token
FLASHBOARD_CONNECTION_STRING=your-read-only-connector-uri
```

Create config with mode 0600 and add .flashboard.env to that project's .gitignore before saving secrets. Ask for a private configuration path or the user to fill it locally, not for passwords in chat. Do not inspect unrelated home-directory credentials. In an existing app, reuse credentials only within the user's authorized scope and confirm the reporting account is read-only.

The database address is resolved from the service/container, not the agent's laptop or browser. A laptop database on Docker Desktop commonly uses host.docker.internal; Linux needs a reachable address or an explicit host-gateway mapping. File-backed databases require service-side mounts. The default image includes PostgreSQL, SQLite and DuckDB; other profiles/routes are described by the running connectors command and the repository connector guide. Do not assume source localhost reaches the host machine.

Run commands through the runner, e.g. node /installed/skill/scripts/flashboard.mjs doctor. Explicit process environment overrides .flashboard.env, which overrides the service file. FLASHBOARD_CONFIG and FLASHBOARD_SERVICE_ENV may select other files. An explicit missing file is an error; absent default files are allowed for environment-only usage. Files are parsed as dotenv, never executed as shell code.
