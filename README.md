<div align="center">

<img src="docs/brand/logo-transparent.svg" alt="FlashBoard" width="340" />

# FlashBoard · Open-source embedded analytics

**Your agent builds it. Your app owns it.**

Build customer-facing dashboards with Claude Code or Codex. Keep your login and tenant rules, embed an iframe or React chart, and review changes in Git.

[Product](https://nexusfox88.github.io/FlashBoard/) · [Documentation](https://flashboard.mintlify.app/) · [Deployment guide](https://flashboard.mintlify.app/readiness)

[![npm](https://img.shields.io/npm/v/@flash_board/cli?color=0759bd)](https://www.npmjs.com/package/@flash_board/cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-00a3a6)](LICENSE)

[**Try the interactive demo →**](https://nexusfox88.github.io/FlashBoard/#try) · [Get started](https://flashboard.mintlify.app/quickstart) · [Read the Skill](skills/flashboard/SKILL.md) · [Download 0.4.0](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.4.0)

<a href="https://nexusfox88.github.io/FlashBoard/#codex"><img src="docs/brand/codex.gif" width="896" alt="Codex connects to PostgreSQL, checks Acme sales and embeds a four-chart dashboard in Northwind. Filtering to US shows 804 orders and $105,900 in revenue."></a>

[**Watch in HD with chapters · 40s**](https://nexusfox88.github.io/FlashBoard/#codex)

</div>

**From a dashboard row to your order page and back.** Let a customer filter US orders, open an authorized order, then return to the same total. With [private bookmarks](docs/EMBEDDING.md#return-to-the-same-view-after-closing-an-order), the first query already includes their filters. Your app owns the link, access checks and storage.

[Test two tenants in one iframe](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/) · [Embed one React chart without an iframe](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) · [Review dashboard changes in Git](https://nexusfox88.github.io/FlashBoard/analytics-as-code/) · [Run the SQLite example](examples/embedded-orders/)

## Try an embedded dashboard

```sh
npx --yes @flash_board/cli@0.4.0 demo analytics-demo
cd analytics-demo/host
npm start
```

Node 22.20+ and running Docker Compose are required. Open the printed URL: a real SQLite source, four interactive charts and an Acme-only iframe are already configured. Filter by country, export rows and ask your agent to change the dashboard. [Follow the tutorial](https://flashboard.mintlify.app/first-dashboard) or [add your existing login](https://flashboard.mintlify.app/embedding).

## One skill. From data to dashboard.

Install into your coding agent's project (Node 22.20+):

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Then ask your agent:

> Use the flashboard skill to build a revenue dashboard from my configured read-only data source. Show monthly revenue, orders and revenue by country. Inspect the real schema, verify the numbers, and embed the dashboard in my app with filters and CSV export. Use my backend's user permissions.

The Skill guides your agent through setup, source discovery, query validation, saved charts and iframe integration. You stay in your editor; your users get interactive analytics in your product.

**First time?** Follow the [first embedded dashboard tutorial](docs/FIRST_DASHBOARD.md). Real data needs a running FlashBoard service and read-only database access. Your agent can provision the published container with Docker Compose; no source build is required. The browser-only demo needs neither and uses clearly labeled sample data.

The video pairs a condensed Codex CLI run with browser captures from the resulting app. It uses FlashBoard 0.4.0 and synthetic orders in a read-only PostgreSQL database. The local host scopes the iframe to Acme. Its US revenue matches the filtered CSV. In the replay, `./fb` is a shortcut for the [Skill runner](skills/flashboard/SKILL.md).

## Give your agent the analytics plumbing

| You ask for…                         | FlashBoard supplies…                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| “Use our real data.”                 | Connector discovery, catalog inspection and bounded, validated queries.                                  |
| “Make this useful.”                  | Saved metric, line, bar and table charts with filters, responsive layouts and CSV export.                |
| “Put it in our app.”                 | An iframe renderer, React components and a generated host with session renewal and status notifications. |
| “Each customer sees their own data.” | Backend-issued sessions and enforced row policies derived from your application's verified identity.     |

Your coding agent does the authoring. FlashBoard runs the queries and renders the result. Your application owns login and permissions. There is no internal model subscription to configure.

Connect your agent through the Skill, JSON CLI, typed API or [stdio MCP](docs/MCP.md). They share the same query engine and permissions. FlashBoard does not run its own model.

## Model once. Explore inside your app.

- **Define the numbers.** Turn a read-only [SQL query](docs/SQL_AUTHORING.md) into a dataset, then define reusable [semantic metrics](docs/SEMANTIC_VIEWS.md), ratios and calculations. Discover existing metrics before creating another definition.
- **Let customers explore.** Share filters across charts, compare periods, drill into categories and permitted source rows, and undo selections. The same tenant policy applies to the iframe, React renderer and CSV.
- **Publish deliberately.** Preview related model and dashboard edits in a draft, check dependencies, publish together and roll back the component. Required version conditions prevent an agent from silently overwriting another author's work.
- **Explain and diagnose.** Give viewers opt-in metric explanations. Give authors private SQL diagnostics with request IDs, queue/execution timings and actionable failures.

[SQL datasets](docs/SQL_AUTHORING.md) · [Semantic views](docs/SEMANTIC_VIEWS.md) · [Exploration](docs/DRILLDOWN.md) · [Publish and roll back](docs/RELEASE_WORKFLOW.md) · [Diagnose queries](docs/QUERY_RUNTIME.md)

## Drive the dashboard from your app

```sh
npx --yes @flash_board/cli@0.4.0 demo-controls comparison-demo
cd comparison-demo/host
npm start
```

Choose **US** and apply **10th only**, then **10th and 11th**. March revenue changes from **120** to **200**. February stays at **100**. Only the trend runs again. Switch to **Visitor** and the order rows disappear.

[Check the results against SQLite](docs/FIRST_DASHBOARD.md#compare-from-the-host-toolbar) · [Set permissions from your login](docs/EMBEDDING.md#give-customers-summaries-and-finance-teams-order-details) · [Connect your own filters](docs/EMBEDDING.md#drive-a-comparison-from-your-application)

**Need only a revenue tile?** [Embed a single React chart](docs/EMBEDDING.md#put-one-chart-in-a-react-page) with your app’s theme. The dashboard still defines the audience. [Use your own chart library](examples/analytics/README.md) when viewers can regroup the metric.

## Review a dashboard change in Git

Use a credential scoped to test data in an existing installation. Pull the definitions into a clean directory and inspect SQL and filter values before committing them.

```sh
npx --no-install flashboard pull test
npx --no-install flashboard validate
npx --no-install flashboard plan test
```

If one metric changes, the plan lists every affected dashboard. [Open the private draft](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change) beside the live view. Your publisher applies the approved digest once and can roll back the whole change. [CLI commands](https://flashboard.mintlify.app/cli#review-analytics-in-git) · [Upgrade](docs/UPGRADE.md)

## Where FlashBoard fits

![FlashBoard agentic BI architecture](docs/brand/architecture.svg)

Your coding agent authors the analytics. FlashBoard runs the queries and serves the interactive view. Your application backend remains responsible for identity and row permissions.

## Built to fit your stack

**Which databases can I connect?** Start with the [database setup directory](https://flashboard.mintlify.app/data-sources): PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino, SQL Server, SQLite and DuckDB, with per-engine configuration and explicit support boundaries.

Use the [published npm packages and AMD64/ARM64 containers](docs/REGISTRY_INSTALL.md), or develop from source. The default container includes PostgreSQL, SQLite and DuckDB drivers; additional connector profiles and native adapters cover more systems. Check the [connector matrix](docs/CONNECTORS.md) and verify the actual workload—an installed driver is not a promise that every database feature works.

**The default image supports SQL datasets** on PostgreSQL, SQLite and DuckDB. Your agent can validate SQL, save a dataset, define reusable metrics and embed the result through the same CLI or MCP connection. See [SQL setup](docs/SQL_AUTHORING.md) for supported routes and identity parameters.

**New in 0.4.0** · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Keep SQL datasets, metrics and dashboards with your application. Inspect a read-only plan, preview under a test tenant, apply the reviewed revision once and roll back the whole release.

**Before you ship** · [Check the release evidence](https://github.com/NexusFox88/FlashBoard/releases/download/v0.4.0/release-evidence.json) · [Plan an upgrade](docs/UPGRADE.md)

Use separate [service credentials](docs/SERVICE_CREDENTIALS.md) for authoring and publishing. Your backend verifies each customer’s identity and signs their access. Run one FlashBoard instance per metadata directory and [check capacity and recovery](docs/PRODUCT_READINESS.md) against your own workload.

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
