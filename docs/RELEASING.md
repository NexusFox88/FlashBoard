# Downloads and releases

Use [the installation guide](REGISTRY_INSTALL.md) for a new service. For an existing deployment, read [the upgrade instructions](UPGRADE.md) before changing versions. Choose a versioned archive if your build environment cannot install from npm. Keep the checksum from the same release as the archive.

## Run the sample dashboard

With Node.js 22.20+ and Docker Compose running, open a terminal in a directory where you can create a new project.

```sh
npx --yes @flash_board/cli@0.8.1 demo analytics-demo
cd analytics-demo/host
npm start
```

Open the URL printed by the host. Confirm **4,000** in Acme revenue, then enter `US` in **Country**. Revenue should change to **2,600**. The [guided tutorial](FIRST_DASHBOARD.md) explains how to check tenant isolation and stop the demo.

- **Connect your own data** with [Claude Code or Codex](QUICKSTART.md), or [install the service yourself](REGISTRY_INSTALL.md).
- **Integrate into an existing app** with the [versioned npm packages and GHCR images](REGISTRY_INSTALL.md). The portable bundle below contains the four npm packages. Run the service separately.
- **Already running FlashBoard?** Review the [upgrade steps](UPGRADE.md) before switching versions.

## Download FlashBoard

Source tags through 0.6.0 have new Git commit IDs. The npm packages, container images and downloadable bundles are unchanged. Verify their original checksums and image digests. For release verification use the current repository scripts, which check the exact source tag and build revision for each version. GitHub-generated source archives have changed. Use the attached bundles for byte-for-byte reproduction.

[FlashBoard 0.8.1](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.8.1) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

[Preview a chart in an existing application](CLI_WORKFLOW.md#add-analytics-to-an-existing-app) with `add chart --demo`. Review the file list before applying it. Use `undo` to preview removal.

[Trace a number](EXPLAINING_RESULTS.md#inspect-a-single-data-point) from a chart to its formula and release. Use the query reference to [look up the outcome](QUERY_RUNTIME.md#collect-operations). Only rerun against an unchanged, verifiable snapshot.

Choose a [package for your project](REGISTRY_INSTALL.md#packages-and-upgrades). Embed one React chart, request data for your own UI, validate JSON locally or start a demo from the CLI. Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.1/flashboard-preview-0.8.1.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.1/flashboard-preview-0.8.1.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.1/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.8.1.tar.gz.sha256
mkdir received-0.8.1
tar -xzf flashboard-preview-0.8.1.tar.gz -C received-0.8.1
node received-0.8.1/verify-release.mjs received-0.8.1
```

Expected SHA-256 is `73fe37842f221839718093abe01c0b46a999f4c3ca630e00462a74bfbe06b5fb`.

[Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/52054254140) · [PostgreSQL and Trino](https://github.com/NexusFox88/FlashBoard/actions/runs/52054966646) · [Native PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/52054981444) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/52054994358) · [MCP Registry](https://github.com/NexusFox88/FlashBoard/actions/runs/52055006086)

## Previous release 0.8.0

[FlashBoard 0.8.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.8.0) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

[Trace a number](EXPLAINING_RESULTS.md#inspect-a-single-data-point) from a chart to its formula and release. Use the query reference to [look up the outcome](QUERY_RUNTIME.md#collect-operations). Only rerun against an unchanged, verifiable snapshot.

Choose a [package for your project](REGISTRY_INSTALL.md#packages-and-upgrades). Embed one React chart, request data for your own UI, validate JSON locally or start a demo from the CLI. Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.0/flashboard-preview-0.8.0.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.0/flashboard-preview-0.8.0.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.0/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.8.0.tar.gz.sha256
mkdir received-0.8.0
tar -xzf flashboard-preview-0.8.0.tar.gz -C received-0.8.0
node received-0.8.0/verify-release.mjs received-0.8.0
```

Expected SHA-256 is `dad90caea29d9e39f29028594550c67393cff5d2e12f93b79ad0fa49f5538b07`.

[Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51969845979) · [PostgreSQL and Trino](https://github.com/NexusFox88/FlashBoard/actions/runs/51971171130) · [Native PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51970760434) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51970772728) · [MCP Registry](https://github.com/NexusFox88/FlashBoard/actions/runs/51970788674)

## Previous release 0.7.0

[FlashBoard 0.7.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.7.0) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

[Collect query outcomes across restarts](QUERY_RUNTIME.md#collect-operations) with a dedicated operations reader. Collection is off by default.

Choose a [package for your project](REGISTRY_INSTALL.md#packages-and-upgrades). Embed one React chart, request data for your own UI, validate JSON locally or start a demo from the CLI. Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.7.0/flashboard-preview-0.7.0.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.7.0/flashboard-preview-0.7.0.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.7.0/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.7.0.tar.gz.sha256
mkdir received-0.7.0
tar -xzf flashboard-preview-0.7.0.tar.gz -C received-0.7.0
node received-0.7.0/verify-release.mjs received-0.7.0
```

Expected SHA-256 is `2e09b3d189b20a76fed76c452f2be9e35ad92ef9bd687196f1ee39291ef75939`.

[Source `32632a5`](https://github.com/NexusFox88/FlashBoard/commit/32632a50f0ff027b1ee8f006e267d3d2ca0e10b1) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51874348789) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51875512543) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/51875638381) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51875727735) · [MCP Registry](https://github.com/NexusFox88/FlashBoard/actions/runs/51875764454)

## Previous release 0.6.0

[FlashBoard 0.6.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.6.0) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Choose a [package for your project](REGISTRY_INSTALL.md#packages-and-upgrades). Embed one React chart, request data for your own UI, validate JSON locally or start a demo from the CLI. Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.6.0/flashboard-preview-0.6.0.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.6.0/flashboard-preview-0.6.0.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.6.0/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.6.0.tar.gz.sha256
mkdir received-0.6.0
tar -xzf flashboard-preview-0.6.0.tar.gz -C received-0.6.0
node received-0.6.0/verify-release.mjs received-0.6.0
```

Expected SHA-256 is `609b2ca4e3e945f367b9ef4846ecd32dc45f0e1b47dec4ed3780b16d12af1749`.

[Source `v0.6.0`](https://github.com/NexusFox88/FlashBoard/tree/v0.6.0) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51752413993) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51753406063) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/51753425165) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51753440484) · [MCP Registry](https://github.com/NexusFox88/FlashBoard/actions/runs/51753462385)

## Previous release 0.5.0

[FlashBoard 0.5.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.5.0) · [Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.5.0/flashboard-preview-0.5.0.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.5.0/flashboard-preview-0.5.0.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.5.0/release-evidence.json)

Use the matching CLI and service to compare dashboard results with independent totals. Check query diagnostics by server request ID.

Expected SHA-256 is `0f171e6ca9f368939fcfdbf6d9367aa32f2b240fb9a48c419d2d4a7d46a3f3bf`.

[Source `v0.5.0`](https://github.com/NexusFox88/FlashBoard/tree/v0.5.0) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51745173314) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51746411142) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/51746428067) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51746446729) · [MCP Registry](https://github.com/NexusFox88/FlashBoard/actions/runs/51746471537)

## Previous release 0.4.3

[FlashBoard 0.4.3](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.4.3) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Choose a [package for your project](REGISTRY_INSTALL.md#packages-and-upgrades). Embed one React chart, request data for your own UI, validate JSON locally or start a demo from the CLI. The service contract stays at 0.4.0.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.3/flashboard-preview-0.4.3.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.3/flashboard-preview-0.4.3.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.3/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.4.3.tar.gz.sha256
mkdir received-0.4.3
tar -xzf flashboard-preview-0.4.3.tar.gz -C received-0.4.3
node received-0.4.3/verify-release.mjs received-0.4.3
```

Expected SHA-256 is `bf5659b320634470a4b7eaf52ec7c5530dbc96e4810212b42254383d3266d903`.

[Source `v0.4.3`](https://github.com/NexusFox88/FlashBoard/tree/v0.4.3) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51307351637) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51308803514) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/51308824257) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51308850309)

## Previous release 0.4.2

[FlashBoard 0.4.2](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.4.2) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Find the CLI by its [MCP server identity](MCP.md) and choose a specialist Skill for a dashboard, single React chart, multi-tenant access test or Git review. This distribution patch keeps the 0.4.0 service contract.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.2/flashboard-preview-0.4.2.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.2/flashboard-preview-0.4.2.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.2/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.4.2.tar.gz.sha256
mkdir received-0.4.2
tar -xzf flashboard-preview-0.4.2.tar.gz -C received-0.4.2
node received-0.4.2/verify-release.mjs received-0.4.2
```

Expected SHA-256 is `8105ef036debc49cc09982b3e01ff4b839a23b06b7519d056dd3f2d1726270d1`.

[Source `v0.4.2`](https://github.com/NexusFox88/FlashBoard/tree/v0.4.2) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/51280382674) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/51281647200) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/51281665879) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/51281685768)

## Previous release 0.4.0

[FlashBoard 0.4.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.4.0) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Keep SQL datasets, metrics and dashboards with your application. Inspect a read-only plan, preview under a test tenant, apply the reviewed revision once and roll back the whole release.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.0/flashboard-preview-0.4.0.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.0/flashboard-preview-0.4.0.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.0/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.4.0.tar.gz.sha256
mkdir received-0.4.0
tar -xzf flashboard-preview-0.4.0.tar.gz -C received-0.4.0
node received-0.4.0/verify-release.mjs received-0.4.0
```

Expected SHA-256 is `78c542ef214d1f7b890975fa31786a9ad6e672f7c69be50301cd258dab979e52`.

[Source `v0.4.0`](https://github.com/NexusFox88/FlashBoard/tree/v0.4.0) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/50952184997) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50953749173) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/50953755866) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50953762226)

## Previous release 0.3.3

[FlashBoard 0.3.3](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.3.3) · [Use your own charts with governed metrics](https://flashboard.mintlify.app/embedding#use-your-own-chart-library)

Render a signed metric in your own KPI, ECharts panel or table. Read the authorized catalog, reconcile totals with the saved view and reuse the result when switching renderers.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.3/flashboard-preview-0.3.3.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.3/flashboard-preview-0.3.3.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.3/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.3.3.tar.gz.sha256
mkdir received-0.3.3
tar -xzf flashboard-preview-0.3.3.tar.gz -C received-0.3.3
node received-0.3.3/verify-release.mjs received-0.3.3
```

Expected SHA-256 is `d186a0369e6ca3f63b09e125f7d254a53c001d37c3810aad9e3071bc61ae9bc9`.

[Source `v0.3.3`](https://github.com/NexusFox88/FlashBoard/tree/v0.3.3) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/50949127154) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50951349248) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/50951356040) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50951364577)

## Previous release 0.3.2

[FlashBoard 0.3.2](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.3.2) · [Embed one chart in a React page](https://flashboard.mintlify.app/embedding#put-one-chart-in-a-react-page)

Show a customer one saved total, trend or table in your React layout. Match your theme and run only the selected chart. Keep a separate dashboard for audiences with different access.

[Integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.2/flashboard-preview-0.3.2.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.2/flashboard-preview-0.3.2.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.2/release-evidence.json)

```sh
shasum -a 256 -c flashboard-preview-0.3.2.tar.gz.sha256
mkdir received-0.3.2
tar -xzf flashboard-preview-0.3.2.tar.gz -C received-0.3.2
node received-0.3.2/verify-release.mjs received-0.3.2
```

Expected SHA-256 is `0bfc0a8d099f8cb0d8bbb5b39c067f56d083922a00651101f3cf12377410463a`.

[Source `v0.3.2`](https://github.com/NexusFox88/FlashBoard/tree/v0.3.2) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/50946682665) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50948334229) · [PostgreSQL native](https://github.com/NexusFox88/FlashBoard/actions/runs/50948342426) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50948348718)

## Previous release 0.3.1

[FlashBoard 0.3.1](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.3.1) adds [order actions and private deep links](EMBEDDING.md#open-an-order-from-a-dashboard-row). Use the matching [packages and service](REGISTRY_INSTALL.md) and [upgrade the browser controller](UPGRADE.md).

[Download the integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.1/flashboard-preview-0.3.1.tar.gz) · [SHA-256](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.1/flashboard-preview-0.3.1.tar.gz.sha256) · [Public installation results](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.1/release-evidence.json)

Download the archive and checksum into an empty directory. On macOS use `shasum -a 256 -c` for the first step.

```sh
sha256sum -c flashboard-preview-0.3.1.tar.gz.sha256
mkdir received-0.3.1
tar -xzf flashboard-preview-0.3.1.tar.gz -C received-0.3.1
node received-0.3.1/verify-release.mjs received-0.3.1
```

Expected SHA-256 is `3349136700719a018804571de7ca4a9fe867ef187478fda850f0fc2e101e83a9`.

[Source `v0.3.1`](https://github.com/NexusFox88/FlashBoard/tree/v0.3.1) · [Registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/50935209598) · [PostgreSQL](https://github.com/NexusFox88/FlashBoard/actions/runs/50936991940) · [PostgreSQL with native drivers](https://github.com/NexusFox88/FlashBoard/actions/runs/50936999475) · [SQLite and login](https://github.com/NexusFox88/FlashBoard/actions/runs/50937005826)

## Previous release 0.3.0

**Upgrading from 0.2.2** — Load the original `CONNECTION_KEY` into the maintenance process before restoring a backup. In 0.3.0 restored copies start with service credentials disabled and saved viewer sessions removed. Follow the [recovery checklist](DEPLOYMENT.md#restore-into-a-separate-directory) to rotate secrets and authorize the host again. Ordinary restarts and metadata migrations preserve the existing grants.

Use [the 0.3.0 release page](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.3.0) to check availability. The [portable integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.0/flashboard-preview-0.3.0.tar.gz) contains the matching CLI, browser client, schema and React packages. Download the [checksum](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.0/flashboard-preview-0.3.0.tar.gz.sha256) into the same directory.

```sh
sha256sum -c flashboard-preview-0.3.0.tar.gz.sha256
mkdir received-0.3.0
tar -xzf flashboard-preview-0.3.0.tar.gz -C received-0.3.0
node received-0.3.0/verify-release.mjs received-0.3.0
```

On macOS use `shasum -a 256 -c` for the checksum. Expected SHA-256 is `14a03316027b86708981b3a7253d87bf29588d426dd4f84e9885b0932fe4d279`. Check [source commit `9fac835`](https://github.com/NexusFox88/FlashBoard/tree/v0.3.0) against the [public installation evidence](https://github.com/NexusFox88/FlashBoard/releases/download/v0.3.0/release-evidence.json). For a running example use the [host controls tutorial](FIRST_DASHBOARD.md#compare-from-the-host-toolbar). Read the [upgrade instructions](UPGRADE.md) before changing an existing service.

## Previous release 0.2.2

[FlashBoard 0.2.2](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.2.2) lets viewers [compare the records behind two periods](DRILLDOWN.md#compare-the-rows-behind-two-periods) and authors [review changes in a signed iframe](RELEASE_WORKFLOW.md#review-the-draft-in-your-app) before publishing.

- [Portable integration bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.2.2/flashboard-preview-0.2.2.tar.gz)
- [Bundle checksum](https://github.com/NexusFox88/FlashBoard/releases/download/v0.2.2/flashboard-preview-0.2.2.tar.gz.sha256)
- [Publication and public-installation evidence](https://github.com/NexusFox88/FlashBoard/releases/download/v0.2.2/release-evidence.json)

For a 0.2.2 deployment, keep all four packages and the service on 0.2.2. The manifest identifies the exact source commit. The release evidence includes anonymous installations and a login test with an isolated HTTPS identity provider.

### Verify the 0.2.2 download

Download the bundle and checksum to an empty directory. On macOS, replace `sha256sum -c` with `shasum -a 256 -c`.

```sh
sha256sum -c flashboard-preview-0.2.2.tar.gz.sha256
mkdir received-0.2.2
tar -xzf flashboard-preview-0.2.2.tar.gz -C received-0.2.2
node received-0.2.2/verify-release.mjs received-0.2.2
```

Expected SHA-256 is `fe2be6d572b9725ef7e8e9e34c2ae29cc8df3450d34ca5b1196d021c4e3f867a`. The manifest must report version `0.2.2` and [source commit `a2a790e`](https://github.com/NexusFox88/FlashBoard/tree/v0.2.2). See [the registry publication](https://github.com/NexusFox88/FlashBoard/actions/runs/49561243951) for the package and multi-platform image jobs.

## Previous release: 0.1.2

[FlashBoard v0.1.2](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.1.2) was published on 2026-12-10. Its assets can be downloaded without GitHub authentication and are independent of the 14-day Actions artifact retention.

This version introduces the @flash_board npm scope and the new FlashBoard visual identity. It includes iframe dashboard status, per-chart query notifications, the standard host observer and direct React callbacks. It also fixes renewal when the backend returns an identical token. The [previous version](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.1.0-preview.8697305) remains available for existing deployments.

Download both attachments into a new directory:

- [Integration package bundle](https://github.com/NexusFox88/FlashBoard/releases/download/v0.1.2/flashboard-preview-0.1.2-3b5a4bf5b26e.tar.gz)
- [Whole-bundle SHA-256 checksum](https://github.com/NexusFox88/FlashBoard/releases/download/v0.1.2/flashboard-preview-0.1.2-3b5a4bf5b26e.tar.gz.sha256)

From that directory, verify and extract:

```sh
# Linux; on macOS use shasum -a 256 -c with the same checksum filename.
sha256sum -c flashboard-preview-0.1.2-3b5a4bf5b26e.tar.gz.sha256
mkdir received-preview
tar -xzf flashboard-preview-0.1.2-3b5a4bf5b26e.tar.gz -C received-preview
cd received-preview
node verify-release.mjs .
```

The verifier requires Node 22+. The expected archive SHA-256 is `5ee09135de46fe876583576122543ba8d4215bb2b2e03c182476af8fc19f899c`; the manifest sourceCommit must be `3b5a4bf5b26e9ec73d44e90f1eeb2e6b50675616`. Both public attachments were downloaded without credentials after publication, the archive was compared byte-for-byte with the accepted CI artifact, and all four package hashes passed the shipped verifier. Checksums establish byte consistency, not signed publisher identity.

Install the matching schema/client/CLI archives in your application, then follow [the prebuilt deployment guide](REGISTRY_INSTALL.md). Run flashboard deploy to generate Compose configuration for the public ghcr.io/nexusfox88/flashboard:0.1.2 image. No source checkout or product build is required. The bundle's original README also describes an optional source deployment; use the prebuilt guide for container installation. The four @flash_board packages are also published on npm with provenance.

All three public image profiles (0.1.2, 0.1.2-trino, 0.1.2-native) support linux/amd64 and linux/arm64. The base image manifest digest is `sha256:785b05d51c3b0ba16bf8a06ca4740a6e2706a8ca40d5cb5eaa6e300548bc41b6`. [Container publication and installed-flow verification](https://github.com/NexusFox88/FlashBoard/actions/runs/48525423953) passed for both architectures; anonymous manifest reads confirmed public access. Those image-job checks used package archives. Separately, [public npm installation acceptance](https://github.com/NexusFox88/FlashBoard/actions/runs/48526859965) passed on both architectures using registry packages, anonymous pulls and desktop/narrow browsers. The container publication run initially failed its separate npm job with EOTP; [the npm-only retry](https://github.com/NexusFox88/FlashBoard/actions/runs/48526260889) succeeded after the CI token was corrected.

The published archive was installed in a clean project and its generated host verified with a real read-only PostgreSQL fixture and desktop/narrow Chromium, including scoped queries, filtering, CSV, query-status completion and renewal. This is evidence for the documented workflow, not certification of every database or identity provider.

For an existing integration, back up metadata and its matching key, upgrade the service and packages together, then generate a new host in a separate directory. Copy and serve embed-events.mjs, wire observer.navigate into session delivery, and retain your own authentication/row-policy callbacks. Clear the observer on logout and stop it on teardown. init does not migrate existing hosts. Old iframe URLs continue to work without notifications; see the [notification contract](CONTRACT.md#iframe-notifications).

## Build packages from source

From a clean checkout with Node 22+ and npm, run `npm ci`, then `npm run pack:release`. This builds the packages and UI before packing. The four public workspace packages (schema, client, React and CLI) must have the same version as the root package. Every internal @flash_board dependency must pin exactly that version. Update the lockfile along with version changes. External peer ranges such as React remain independent.

Packing creates these files in `release/`:

- Four `flash_board-NAME-VERSION.tgz` packages.
- `manifest.json`: format version 1, release version, ordered package names, filenames, byte sizes and SHA-256 digests. CI builds also include sourceCommit from the workflow commit SHA; ordinary local builds omit it.
- `SHA256SUMS`: the same hashes in standard checksum-file format.
- `verify-release.mjs` and `release-manifest.mjs`: zero-dependency Node verification tools.
- `README.md`: standalone recipient installation instructions, copied from PACKAGE_INSTALL.md.

The packer stages all packages and checks their identities before replacing output files, writes the manifest last, and removes its staging directory on success or failure. It suppresses npm lifecycle hooks during packing; the preceding build is mandatory. Existing unrelated or older-version files are not deleted. Consumers must use the manifest's exact four entries instead of installing every tarball matched by a wildcard. Do not run multiple packers against the same output directory. Replacement of the entire set is not atomic; interrupted replacement can leave a mismatched set that verification rejects. Run packing again before using it.

Run `npm run verify:release`, or `node scripts/verify-release.mjs PATH_TO_RELEASE`, before consuming or distributing the artifacts. The verifier requires all four canonical filenames, rejects symlinks and missing/modified files, checks byte sizes and SHA-256, and checks the checksum list against the manifest. Success is JSON on stdout; failures are a redacted RELEASE_INVALID JSON error on stderr with exit code 1. On a system with sha256sum, `(cd release && sha256sum --check SHA256SUMS)` additionally checks the listed bytes; it does not replace manifest validation.

`TEST_DATABASE_URL=... npm run test:distribution` verifies the manifest before installing the exact named artifacts in a fresh directory, then runs the real agent authoring and embed workflow. It uses an isolated database initialized from tests/fixture.sql, never a production source. Installed package filenames are derived from the verified release version rather than a hard-coded version. Existing CI runs this path for its main and StarRocks jobs.

Hashes detect corruption and mismatched artifacts, not publisher identity. Someone able to replace both the package and manifest can recompute the hashes. This is not signed provenance, a software bill of materials or proof of reproducible builds across machines. Keep the manifest and checksum file with the four archives and obtain them through a trusted distribution channel. Deploy the service separately using the matching published GHCR image; the service is not one of these four npm packages.

No npm registry publication, public container publication or GitHub release is performed by these commands. The release above was published separately from accepted CI artifacts. npm publication now includes GitHub Actions provenance; automated public release promotion remains pending; do not present locally generated archives as a published release. Preserve the MIT license and all third-party notices in shipped artifacts.

Distribute the complete directory so recipients can run `node verify-release.mjs .` from it without a source checkout or npm installation. The companion scripts and README are not covered by the package manifest checksums; obtain the entire bundle from a trusted source. Verification never executes package contents or installs dependencies. See [recipient instructions](PACKAGE_INSTALL.md).

## Download a CI bundle

The **Verify upstream connector runtime** workflow saves a `flashboard-preview-COMMIT-ATTEMPT` artifact after its database, installed-package, image recovery and browser checks succeed, followed by a final manifest verification. Upload is enabled for push/manual runs, not pull-request runs. This is a temporary CI bundle with 14-day retention, not a GitHub Release, npm publication or container image. Earlier runs created before this upload step have no such artifact.

Open the repository's Actions tab, select a successful run for the source commit you intend to use, and download its artifact. Check that **Verify independent distribution** also passed for that same commit before using it as release evidence; these are separate workflows. Do not infer that another commit passed because its branch has a green run. Record the commit and run URL with your deployment.

For a repeatable download, use the source checkout's helper with Node 22+ and an authenticated GitHub CLI (`gh`). Supply the numeric **upstream workflow run ID**, not a commit or artifact ID, and a destination that does not exist:

```sh
node scripts/fetch-preview.mjs RUN_ID /absolute/path/to/new-preview-directory
```

The helper checks the canonical repository and successful push/manual run, requires a successful independent-distribution run for the exact same commit, downloads the artifact for that run attempt, and validates archive hashes and the manifest's sourceCommit. It requires the recipient README and standalone verifier files. It records both workflow URLs, source commit and package version in SOURCE.json alongside the bundle. Existing directories are never overwritten; failed downloads/verification remove the newly reserved destination and temporary files. Failures return PREVIEW_FETCH_FAILED without exposing GitHub CLI stderr or signed download URLs. Expired artifacts require a new verified run. This helper performs no installation, publication or package-code execution; it uses the verifier from your source checkout. Companion-file presence is checked, but their authenticity still relies on the trusted workflow artifact. SOURCE.json is a local receipt, not a signed attestation.

Extract the downloaded ZIP into a new directory. It contains the four package archives, manifest, checksum list, two verifier scripts and recipient README. From the extracted directory, run `node verify-release.mjs .`, then follow its README to install matching archives in your application. Deploy the service separately: use the published image when its source revision matches the bundle, or build the matching revision for an unreleased CI build. The bundle contains client-side integration packages and the CLI, not a server or reporting data.

GitHub may require sign-in and repository access to download artifacts. Expired or missing artifacts can be rebuilt from the recorded source revision using the local release commands above. The artifact name and workflow association identify which run produced the files; they do not provide signed build provenance or change the checksum trust model. Do not treat CI artifact retention as long-term release hosting.

### Replay verification against a downloaded bundle

The installed-package verifiers accept an optional extracted release directory. They verify and install that exact bundle without replacing the source checkout's release/ files. Use the matching source commit, build its server first, and initialize only dedicated synthetic fixtures as described in [testing](TESTING.md). These are maintainer acceptance commands, not commands to run against customer databases:

```sh
# Native executor; TEST_DATABASE_URL must refer to the isolated read-only fixture.
npm run test:distribution -- /absolute/path/to/extracted-bundle

# Independent executor; also supply CONNECTOR_PYTHON for the isolated driver environment.
VERIFY_CONNECTOR_BROWSER=1 npm run test:distribution:upstream -- /absolute/path/to/extracted-bundle
```

The optional argument defaults to release/. Extra arguments are rejected. The independent verifier copies the received bundle into its temporary installation directory, runs its shipped verifier and installs those archives. It compares generated authoring examples and the recipient README against the matching checkout. A mismatch is a failed acceptance check; do not edit downloaded artifacts to make it pass. This tests compatibility with that built server and fixture, not every server/package version combination.

CI sourceCommit is a validated 40-character lowercase Git SHA label, preserved in standalone verifier output. Compare it with the selected workflow run and record it when reporting issues. Older/local manifests without the optional field remain valid. This label is supplied by the CI environment; it is not a signed attestation, does not prove a clean build tree and is not covered by the archive-only SHA256SUMS file. Preserve the trusted run URL with the bundle. CLI version continues to report the package version, not this build-source label.

## Collect release attachments

Use the release tooling on `main` with Node 22+, `tar` and an authenticated GitHub CLI. Copy each numeric run ID from the end of its Actions URL. All runs must have succeeded for the same commit in `NexusFox88/FlashBoard`. Collect before the workflow artifacts expire. Each output directory must be new.

**Before publication**, inspect the portable archive from the upstream connector run. This command checks the other required CI runs, the archive checksum, its contents and the four packages. It preserves the original archive bytes. Keep `candidate.json` for internal review.

```sh
work=$(mktemp -d)
node scripts/collect-release.mjs "$UPSTREAM_ID" "$work/candidate"
```

**After registry publication**, run `registry-acceptance.yml` three times on the same revision. Use base with PostgreSQL, native with PostgreSQL and native with tutorial SQLite, in that order below. Each run covers Linux AMD64 and ARM64. Supply the successful `publish.yml` run ID first, followed by those three acceptance run IDs.

```sh
node scripts/collect-release.mjs "$UPSTREAM_ID" "$work/release" \
  "$PUBLISH_ID" "$BASE_POSTGRES_ID" "$NATIVE_POSTGRES_ID" "$NATIVE_SQLITE_ID"
```

For 0.3.0 onward, the collector reads npm and GHCR anonymously, checks package bytes against CI, verifies the three image indexes and their platform manifests, and checks the six installation receipts. It never publishes or runs downloaded helpers. If any input is missing or inconsistent, preserve the failed run and repeat the affected check. Never substitute a local build.

**Before opening onboarding**, review the archive, its `.sha256` and `release-evidence.json` in `$work/release`. Attach all three to the GitHub Release for that exact commit. After publication run `node scripts/record-onboarding.mjs check-release 0.3.1` with the actual version. A draft, an unpublished candidate or a mismatched tag cannot start formal onboarding.

## Create a portable release archive

To retain a verified build beyond CI artifact expiry or hand it to another operator as one file, use Node 22+ and tar on PATH:

```sh
node scripts/bundle-preview.mjs /absolute/path/to/verified-preview /absolute/path/to/new-output-directory
```

The output directory must not exist and its parent must exist. The command validates the four archives, stages only the manifest-listed packages, manifest/checksums, standalone verifier scripts, README and optional SOURCE.json receipt, then creates flashboard-preview-VERSION-COMMIT.tar.gz and a matching .sha256 file. A local manifest without a source commit uses local in the filename; that does not establish source identity. Unrelated files such as .env are excluded. Selected files must be nonempty regular files; symlinks fail. The input is not changed, existing output is not overwritten, and a failed build removes its newly created output. No package lifecycle code is executed and nothing is uploaded.

The outer checksum covers the complete archive, including companion scripts and README that the inner package manifest does not hash. Obtain the checksum through a trusted channel: it detects changed bytes, not publisher identity. It is not signed provenance. The archive is not guaranteed byte-reproducible because tar metadata/timestamps can vary. Preserve the original source/run receipt with deployments.

Recipients should check the whole-file checksum before extracting into a new directory, then run node verify-release.mjs . there and follow the included README. For example, from the directory containing the archive and its .sha256 file (replace the filename exactly):

```sh
# Linux; on macOS use shasum -a 256 -c instead of sha256sum -c.
sha256sum -c flashboard-preview-VERSION-COMMIT.tar.gz.sha256
mkdir received-preview
tar -xzf flashboard-preview-VERSION-COMMIT.tar.gz -C received-preview
cd received-preview
node verify-release.mjs .
```

New upstream CI runs also build this archive after the database, image/recovery, installed-package and browser checks, then save a separate flashboard-portable-COMMIT-ATTEMPT artifact on successful push/manual runs. Pull-request runs build it but do not upload it. The original flashboard-preview artifact remains unchanged for fetch-preview.mjs and received-directory verifiers. Downloading the portable artifact from GitHub yields a ZIP containing the .tar.gz and its .sha256; extract that outer ZIP first, then use the checksum/extraction steps above. Both CI artifacts retain the same 14-day limit. Check independent-distribution success for the exact same commit before treating either artifact as accepted release evidence.

Store or attach both output files in your chosen release channel. Creating this archive does not publish a GitHub Release, extend GitHub artifact retention or publish npm/container packages. A server is not included: deploy the matching published image, or build the matching source revision for an unreleased build.
