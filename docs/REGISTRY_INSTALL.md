# Install the service

Run FlashBoard alongside your application. The service connects to your database and serves the embedded dashboard; your coding agent uses the CLI to create and update it.

**Using the Skill?** Follow the [quickstart](QUICKSTART.md) and let your agent perform these steps. This page is for setting up the service yourself. No source checkout or build is needed.

For Git-managed analytics, configure a [private test tenant](RELEASE_WORKFLOW.md#preview-and-promote-a-git-change) after creating the test dashboard. No preview rule is enabled by default.

## What should I install?

- **A chart over existing rows.** Start with [React components](COMPONENTS.md). You can skip the service.
- **A report in an existing project.** [Preview the app changes](CLI_WORKFLOW.md) before installing dependencies.
- **Queries against your database.** Continue below. Choose the image for [your database](DATA_SOURCES.md) before starting the service. The default image and the native image use different driver families.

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
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.8.2
npx --no-install flashboard deploy analytics-service
```

This creates `analytics-service/compose.yaml`, a private `.env` with new instance keys, and a deployment README. It does not start the service or overwrite an existing directory. Keep these files and keys: the service needs them to read its saved connections.

## 3. Choose the image before starting

For the [database setup guides](DATA_SOURCES.md), edit `analytics-service/compose.yaml`:

- Pin the 0.8.1 native image in Compose with `ghcr.io/nexusfox88/flashboard@sha256:0a4ec43117342c22da6e8b7813b5934fc13e7cec07058247c0878f226734b29d`. The [two-tenant example](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/) keeps its original 0.4.0 image for reproducibility.
- Remove `UPSTREAM_SCHEMAS` and `UPSTREAM_TIMEOUT_MS` from its environment.
- Preserve the generated keys, metadata volume and other settings.

This profile includes PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino, SQL Server, SQLite and DuckDB. Each database guide describes its supported connection options. For SQLite or DuckDB, also add the read-only source-file mount before starting.

Already running FlashBoard? Reuse that instance. Do not change its image profile underneath saved connections without checking compatibility and backing up metadata.

**Other published profiles.**

The generated default image, `ghcr.io/nexusfox88/flashboard:0.8.1`, uses the extracted PostgreSQL, SQLite and DuckDB drivers. `0.8.1-trino` adds the extracted Trino driver. These profiles use different URI options from the native recipes; keep their `UPSTREAM_*` configuration. See [deployment profiles](DEPLOYMENT.md#independent-connector-compose) and [connector reference](reference/CONNECTORS.md).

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

Back up metadata and instance keys before upgrading. See [deployment](DEPLOYMENT.md) for operation and recovery, and [deployment requirements](PRODUCT_READINESS.md) for credential scope and single-writer requirements.

## Packages and upgrades

| What you want to build                        | Install                                                                  | Example                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| One chart in a React 19 page                  | [@flash_board/react](https://www.npmjs.com/package/@flash_board/react)   | [Filter a chart from your toolbar](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) |
| A custom chart or table with tenant isolation | [@flash_board/client](https://www.npmjs.com/package/@flash_board/client) | [Compare ECharts with a table](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/)  |
| A CI check for dashboard JSON                 | [@flash_board/schema](https://www.npmjs.com/package/@flash_board/schema) | [Review a metric change in Git](https://nexusfox88.github.io/FlashBoard/analytics-as-code/)           |
| A dashboard built by your coding agent        | [@flash_board/cli](https://www.npmjs.com/package/@flash_board/cli)       | [Connect an MCP client](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/)              |

[Run team analytics with a real Next.js login](https://github.com/NexusFox88/saas-starter/tree/flashboard-activity). This FlashBoard-maintained fork of the Next.js SaaS Starter uses its existing PostgreSQL activity log and team roles. Compare two owners, then demote one and verify the next request returns 403.

The npm CLI **0.8.2** installs schema and client **0.8.1** for the 0.8.1 service. Review [usage reporting](reference/CLI.md#optional-usage-reporting) before your first command. For direct React embedding, install `@flash_board/react@0.8.1` and React in your application.

If upgrading from the old `@flashboard` archive packages, replace those dependencies and imports with matching `@flash_board` packages together. Preserve your authentication integration and row policies; generate replacement host files into a new directory.

### Public installation checks

[Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change) · [Installation receipts](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.1/release-evidence.json)

[Source `v0.8.1`](https://github.com/NexusFox88/FlashBoard/tree/v0.8.1) · [Verify the download](RELEASING.md#download-flashboard)

### 0.7.0 installation checks

[Source `32632a5`](https://github.com/NexusFox88/FlashBoard/commit/32632a50f0ff027b1ee8f006e267d3d2ca0e10b1) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51874348789) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51875512543) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/51875638381) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51875727735) · [MCP Registry](https://github.com/NexusFox88/FlashBoard/actions/runs/51875764454)

### 0.3.3 installation checks

[Use your own charts with governed metrics](https://flashboard.mintlify.app/embedding#use-your-own-chart-library) · [Installation receipts](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.3/release-evidence.json)

[Source `v0.3.3`](https://github.com/NexusFox88/FlashBoard/tree/v0.3.3) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/50949127154) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50951349248) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/50951356040) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50951364577)

### 0.3.2 installation checks

[Embed one chart in a React page](https://flashboard.mintlify.app/embedding#put-one-chart-in-a-react-page) · [Installation receipts](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.2/release-evidence.json)

[Source `v0.3.2`](https://github.com/NexusFox88/FlashBoard/tree/v0.3.2) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/50946682665) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50948334229) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/50948342426) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50948348718)

### 0.3.1 installation checks

[Download 0.3.1](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.3.1) and inspect the [public installation receipts](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.1/release-evidence.json). Both PostgreSQL profiles test an authorized order, a private deep link and restoration before the first query.

[PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50936991940) · [PostgreSQL with native drivers](https://github.com/NexusFox88/FlashBoard/actions/runs/50936999475) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50937005826)

### Previous release checks

[Download 0.3.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.3.0) or inspect the [package integrity values and image digests](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.0/release-evidence.json). Each public check uses a fresh installation on Linux AMD64 and ARM64.

| Check                                                                                                                                                                                | What to verify in your app                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [PostgreSQL, default image](https://github.com/NexusFox88/FlashBoard/actions/runs/50850934973) and [native image](https://github.com/NexusFox88/FlashBoard/actions/runs/50850943508) | Register a SQL dataset, verify the tenant total and filter an iframe. Review both periods and export the previous rows. Publish, check the old draft is rejected, then roll back.                                                    |
| [SQLite tutorial and OIDC](https://github.com/NexusFox88/FlashBoard/actions/runs/50850950386)                                                                                        | [Filter from the application toolbar](FIRST_DASHBOARD.md#compare-from-the-host-toolbar). Check that only the trend runs again. [Switch accounts](EMBEDDING.md#verify-access-in-one-browser) and verify old details are inaccessible. |

See [0.2.2 public installation evidence](https://github.com/NexusFox88/FlashBoard/releases/download/v0.2.2/release-evidence.json) for the tested image digests, source commit and per-architecture checks. To verify your deployment, [compare two periods](DRILLDOWN.md#compare-the-rows-behind-two-periods) inside a [draft iframe](RELEASE_WORKFLOW.md#review-the-draft-in-your-app), then publish and roll back in a test workspace. See [tested versions and limits](reference/CONNECTORS.md) for database coverage.

#### 0.2.2 workflow runs

On an isolated PostgreSQL database the [default image](https://github.com/NexusFox88/FlashBoard/actions/runs/49563640409) and [native image](https://github.com/NexusFox88/FlashBoard/actions/runs/49563652814) use the same test data and application policy. The live KPI is 350 across all periods. The draft compares March 10 (120) with February 10 (100). Switching to previous rows should export only February 10 for the signed tenant. Publishing must invalidate the draft link. A fresh live session after rollback should show 350 again.

The [SQLite demo and OIDC checks](https://github.com/NexusFox88/FlashBoard/actions/runs/49563665208) cover a different example with an isolated identity provider. Use the [first dashboard tutorial](FIRST_DASHBOARD.md) for that fixture.

Maintaining a release? Use the [publishing reference](REGISTRY_PUBLISHING.md).
