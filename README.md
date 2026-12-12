<div align="center">

<img src="docs/brand/logo-transparent.svg" alt="FlashBoard" width="340" />

# Your agent builds it. Your app owns it.

**Turn a question about your data into an interactive dashboard inside your app.**

Bring your own Claude Code, Codex, Cursor or OpenCode. FlashBoard gives your agent the tools to connect data, build charts and ship embedded analytics.

[![npm](https://img.shields.io/npm/v/@flash_board/cli?color=0759bd)](https://www.npmjs.com/package/@flash_board/cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-00a3a6)](LICENSE)

[**Try the interactive demo →**](https://nexusfox88.github.io/FlashBoard/) · [Get started](https://flashboard.mintlify.site/quickstart) · [Read the Skill](skills/flashboard/SKILL.md) · [Download 0.1.3](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.1.3)

</div>

## Try an embedded dashboard

```sh
npx --yes @flash_board/cli@0.1.3 demo analytics-demo
cd analytics-demo/host
npm start
```

Node 22.20+ and running Docker Compose are required. Open the printed URL: a real SQLite source, four interactive charts and an Acme-only iframe are already configured. Filter by country, export rows and ask your agent to change the dashboard. [Follow the tutorial](https://flashboard.mintlify.site/first-dashboard) or [add your existing login](https://flashboard.mintlify.site/embedding).

## One skill. From data to dashboard.

Install into your coding agent's project (Node 22.20+):

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Then ask your agent:

> Use the flashboard skill to build a revenue dashboard from my configured read-only data source. Show monthly revenue, orders and revenue by country. Inspect the real schema, verify the numbers, and embed the dashboard in my app with filters and CSV export. Use my backend's user permissions.

The Skill guides your agent through setup, source discovery, query validation, saved charts and iframe integration. You stay in your editor; your users get interactive analytics in your product.

**First time?** Follow the [first embedded dashboard tutorial](docs/FIRST_DASHBOARD.md). Real data needs a running FlashBoard service and read-only database access. Your agent can provision the published container with Docker Compose; no source build is required. The browser-only demo needs neither and uses clearly labeled sample data.

[![A real FlashBoard dashboard showing revenue charts and records](docs/dashboard-demo.gif)](https://nexusfox88.github.io/FlashBoard/)

_Actual before/after browser captures with sample data: all markets → US. [Try filtering, chart details and CSV export in the live iframe demo.](https://nexusfox88.github.io/FlashBoard/)_

## Give your agent the analytics plumbing

| You ask for…                         | FlashBoard supplies…                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| “Use our real data.”                 | Connector discovery, catalog inspection and bounded, validated queries.                                  |
| “Make this useful.”                  | Saved metric, line, bar and table charts with filters, responsive layouts and CSV export.                |
| “Put it in our app.”                 | An iframe renderer, React components and a generated host with session renewal and status notifications. |
| “Each customer sees their own data.” | Backend-issued sessions and enforced row policies derived from your application's verified identity.     |

Your coding agent does the authoring. FlashBoard runs the queries and renders the result. Your application owns login and permissions. There is no internal model subscription to configure.

The Skill is the entry point; the CLI and typed API are the execution interface. It is a BI product for customer-facing analytics, not a task board. The public 0.1.3 release does not ship an MCP server. The development tree adds an optional [stdio MCP adapter](docs/MCP.md) over the same service and permissions.

## Where FlashBoard fits

![FlashBoard agentic BI architecture](docs/brand/architecture.svg)

Your coding agent authors the analytics. FlashBoard runs the queries and serves the interactive view. Your application backend remains responsible for identity and row permissions.

## Built to fit your stack

**Which databases can I connect?** Start with the [database setup directory](https://flashboard.mintlify.site/data-sources): PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino, SQL Server, SQLite and DuckDB, with per-engine configuration and explicit support boundaries.

Use the [published npm packages and AMD64/ARM64 containers](docs/REGISTRY_INSTALL.md), or develop from source. The default container includes PostgreSQL, SQLite and DuckDB drivers; additional connector profiles and native adapters cover more systems. Check the [connector matrix](docs/CONNECTORS.md) and verify the actual workload—an installed driver is not a promise that every database feature works.

**Developer preview · 0.1.3.** Administration currently uses a shared token and metadata has a single writer. The generated local host has no application login; production embedding requires your authenticated backend. Read the [readiness assessment](docs/PRODUCT_READINESS.md) before production deployment.

## Go deeper when you need to

| Next step                                        | Guide                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Install the Skill and build your first dashboard | [Quickstart](docs/QUICKSTART.md)                                                      |
| Install or operate the service directly          | [Published installation](docs/REGISTRY_INSTALL.md) · [Deployment](docs/DEPLOYMENT.md) |
| Author and maintain analytics                    | [User guide](docs/USER_GUIDE.md) · [Agent reference](docs/AGENT.md)                   |
| Understand the interfaces                        | [API and SDK](docs/reference/API.md) · [Architecture](docs/reference/ARCHITECTURE.md) |
| Diagnose a failed step                           | [Troubleshooting](docs/TROUBLESHOOTING.md)                                            |
| Build, test or contribute                        | [Contributing](CONTRIBUTING.md) · [Testing](docs/TESTING.md)                          |
| Download release archives                        | [Releases](https://github.com/NexusFox88/FlashBoard/releases)                         |

<details>
<summary>Develop from source</summary>

Node 22+, Python 3 and a C++ toolchain are required for the native SQLite dependency.

```sh
npm ci
npm run build
npm run setup
npm start
```

Open http://localhost:4170. Keep the generated .env private and preserve its keys with metadata backups. See [deployment](docs/DEPLOYMENT.md) for container builds, connector profiles and configuration.

Run npm test and npm run docs:check for local checks. The [testing guide](docs/TESTING.md) covers real-source, installed-package, container and browser verification.

</details>

FlashBoard's implementation is independently authored. The connector package contains locally extracted Apache-2.0 engine code with its notices preserved; it does not install or start the originating BI application. See [reuse boundaries](docs/CONNECTOR_REUSE.md). Report vulnerabilities using the [security policy](SECURITY.md).

Development source also includes [period comparisons](docs/COMPARISON_WINDOWS.md): named metrics can report current/previous values, differences and change rates in KPI, category charts or explicitly position-aligned trends, with both period dates and the same signed scope in iframe and CSV. This work is not in public 0.1.3; opt-in [calendar filling](docs/CALENDAR_FILL.md) distinguishes absent records, NULL and zero. [Cumulative totals and moving averages](docs/WINDOW_METRICS.md) use the same authorized calendar. [Comparison controls](docs/COMPARISON_CONTROLS.md) let viewers change the two periods while retaining fixed restrictions. [Shared dimension controls](docs/DIMENSION_FILTERS.md) connect differently named dataset fields and chart clicks. [Selection history](docs/FILTER_HISTORY.md) lets viewers undo, redo and restore applied filters.

Development source supports [category drill and scoped source rows](docs/DRILLDOWN.md): declare the exploration path and allowed columns, then navigate, undo, renew and export inside the same embed. Time paths can continue into categories and source rows using the saved calendar; public 0.1.3 is unchanged.

Development charts can opt into [result explanations](docs/EXPLAINING_RESULTS.md): metric formulas and dependencies, selected filters, resolved periods, source versions and a query reference. Unknown source freshness stays unknown; SQL and signed policies stay private. Public 0.1.3 does not yet include this feature.

Development authors can [compare and restore earlier definitions](docs/ASSET_HISTORY.md) through CLI, SDK or MCP. Restoration uses the observed current version, normal permissions and dependency checks. History is bounded. For coordinated changes, the [release workflow](docs/RELEASE_WORKFLOW.md) adds unpublished drafts, bounded preview, atomic dependency publication and whole-component rollback. Neither restores source data. Public 0.1.3 is unchanged.

For the development source, [query diagnostics and identity quotas](docs/QUERY_RUNTIME.md) connect chart request IDs to queue/execution timings, safe failures, cancellation, CLI/MCP inspection and signed tenant quotas. Public 0.1.3 has not yet been updated with these APIs.
