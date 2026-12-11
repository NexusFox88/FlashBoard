# Install the service

Run FlashBoard alongside your application. The service connects to your database and serves the embedded dashboard; your coding agent uses the CLI to create and update it.

**Using the Skill?** Follow the [quickstart](QUICKSTART.md) and let your agent perform these steps. This page is for setting up the service yourself. No source checkout or build is needed.

## 1. Prepare your environment

You need Node 22+ and Docker Engine with Compose. Start Docker, then check:

```sh
node --version
docker compose version
docker info --format '{{.ServerVersion}}'
```

The published containers support AMD64 and ARM64. Use a [read-only database account](DATA_SOURCES.md) for the data you want to query.

## 2. Generate a private deployment

Run inside your application's project directory:

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.1.3
npx --no-install flashboard deploy analytics-service
```

This creates `analytics-service/compose.yaml`, a private `.env` with new instance keys, and a deployment README. It does not start the service or overwrite an existing directory. Keep these files and keys: the service needs them to read its saved connections.

## 3. Choose the image before starting

For the [database setup guides](DATA_SOURCES.md), edit `analytics-service/compose.yaml`:

- Set the service image to `ghcr.io/nexusfox88/flashboard:0.1.3-native`.
- Remove `UPSTREAM_SCHEMAS` and `UPSTREAM_TIMEOUT_MS` from its environment.
- Preserve the generated keys, metadata volume and other settings.

This profile includes PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino, SQL Server, SQLite and DuckDB. Each database guide describes its supported connection options. For SQLite or DuckDB, also add the read-only source-file mount before starting.

Already running FlashBoard? Reuse that instance. Do not change its image profile underneath saved connections without checking compatibility and backing up metadata.

**Other published profiles.**

The generated default image, `ghcr.io/nexusfox88/flashboard:0.1.3`, uses the extracted PostgreSQL, SQLite and DuckDB drivers. `0.1.3-trino` adds the extracted Trino driver. These profiles use different URI options from the native recipes; keep their `UPSTREAM_*` configuration. See [deployment profiles](DEPLOYMENT.md#independent-connector-compose) and [connector reference](reference/CONNECTORS.md).

## 4. Start and check the service

```sh
docker compose --project-directory analytics-service config --quiet
docker compose --project-directory analytics-service pull
docker compose --project-directory analytics-service up -d
docker compose --project-directory analytics-service ps
```

Open http://localhost:4170. The default deployment is bound to your machine. If it does not start, check the container status and [troubleshooting guide](TROUBLESHOOTING.md) before changing settings.

Use `config --quiet` to validate Compose without printing private keys. Metadata persists in a Docker volume; do not remove that volume to retry a connection.

## 5. Connect your agent

Return to your application directory. The installed Skill reads `analytics-service/.env` automatically, so you do not need to copy the admin token into chat or commands.

Put your read-only database URI in the project's private `.flashboard.env`, as shown in [Connect your data](CONNECTORS.md). Then ask:

> Use the flashboard skill. My service is configured in analytics-service/.env and my database connection is in .flashboard.env. Verify the service, connect to my data, and build an interactive dashboard in this application. Reuse this deployment and keep credentials private.

The next step is [building and embedding a dashboard](USER_GUIDE.md). For direct CLI use without the Skill, see the [CLI workflow](CLI_WORKFLOW.md); the CLI itself does not automatically load dotenv files.

## Before deploying beyond your laptop

Configure HTTPS, the browser-visible service URL and allowed iframe parent origins. Your application's authenticated backend must issue sessions and derive each user's row permissions. The `init` preview has no login. Use `init-oidc` for the runnable existing-provider login example, or integrate the session adapter into your authenticated backend.

Back up metadata and instance keys before upgrading. See [deployment](DEPLOYMENT.md) for operation and recovery, and [preview limitations](PRODUCT_READINESS.md) for the current shared-admin and single-writer boundaries.

## Packages and upgrades

The current release is **0.1.3**. The CLI installs its matching schema and client dependencies. For direct React embedding, install `@flash_board/react@0.1.3` and React in your application.

If upgrading from the old `@flashboard` archive packages, replace those dependencies and imports with matching `@flash_board` packages together. Preserve your authentication integration and row policies; generate replacement host files into a new directory.

[Public installation verification](https://github.com/NexusFox88/FlashBoard/actions/runs/48550777647) passed with the recommended native image on AMD64 and ARM64: real PostgreSQL queries, scoped embedding, filtering, CSV, renewal and notifications, without building product source. The [base image](https://github.com/NexusFox88/FlashBoard/actions/runs/48550423512) passed the same workflow. This acceptance uses PostgreSQL; other engines have separate coverage. see [tested versions and limits](reference/CONNECTORS.md).

Maintaining a release? Use the [publishing reference](REGISTRY_PUBLISHING.md).
