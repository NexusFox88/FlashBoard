<div align="center">

<img src="docs/brand/logo-transparent.svg" alt="FlashBoard" width="340" />

# FlashBoard · Open-source embedded BI for coding agents

**Turn existing queries into interactive dashboards.** Keep your login, tenant permissions and React charts. No separate BI server.

```sh
npx --yes @flash_board/sdk@0.7.0 add
```

[Installer privacy](docs/reference/CLI.md#optional-usage-reporting) · Enter shares tool usage, **n** declines, **s** skips. Set `DO_NOT_TRACK=1` to run silently. No viewer tracking.

[**Check a 14% margin →**](https://nexusfox88.github.io/FlashBoard/nextjs-embedded-analytics/#orders) · [**Run the SDK sandbox →**](https://nexusfox88.github.io/FlashBoard/sdk-sandbox/) · [FlashBoard vs Drizzle Cube](https://nexusfox88.github.io/FlashBoard/flashboard-vs-drizzle-cube/) · [Drizzle & Prisma setup](integrations/sdk/README.md) · [中文演示](https://nexusfox88.github.io/FlashBoard/zh/nextjs-embedded-analytics/) · [npm](https://www.npmjs.com/package/@flash_board/sdk)

[**Compare three MCP servers**](https://nexusfox88.github.io/FlashBoard/agent-friendly-embedded-bi/) · [**中文选型实测**](https://nexusfox88.github.io/FlashBoard/zh/agent-friendly-embedded-bi/) · [Reproduce the PostgreSQL queries](examples/tenant-query/)

[**Try the playground →**](https://nexusfox88.github.io/FlashBoard/playground/) · [**Start building**](#start-building) · [**Live demo**](https://nexusfox88.github.io/FlashBoard/#try) · [**Use an agent**](#install-the-skill) · [**Run the refund test**](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/#run)

<a href="https://nexusfox88.github.io/FlashBoard/nextjs-embedded-analytics/"><img src="docs/brand/sdk-nextjs.gif" width="896" alt="Interactive access simulation. Switch from Drizzle to Prisma, filter members by role and revoke membership to clear the report."></a>

[Watch Codex fix a revenue error in 60s](https://nexusfox88.github.io/FlashBoard/#refunds) · [Website](https://nexusfox88.github.io/FlashBoard/) · [Documentation](https://flashboard.mintlify.app/) · [Download 0.8.1](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.8.1)

[![SDK on npm](https://img.shields.io/npm/v/@flash_board/sdk?label=SDK&color=0759bd)](https://www.npmjs.com/package/@flash_board/sdk)
[![CLI on npm](https://img.shields.io/npm/v/@flash_board/cli?label=CLI&color=0759bd)](https://www.npmjs.com/package/@flash_board/cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-00a3a6)](LICENSE)

</div>

## Run inside your app

[**Node.js SDK**](integrations/sdk/README.md) · [中文接入指南](integrations/sdk/README.zh-CN.md) · [PostgreSQL model](integrations/sdk/example.mjs)

**Keep your existing React UI.** [Run the Recharts and ECharts example](examples/business-queries/charts.jsx). One headless hook drives both renderers. Select a region in either chart, check how gross margin was calculated and inspect only orders with known costs.

**Connect an existing query.** If your Next.js app already lists scoped orders, members or events, keep that read. Review the generated route and counts before installing.

```sh
npx --yes @flash_board/sdk@0.7.0 inspect --json
npx --yes @flash_board/sdk@0.7.0 plan --query auto --diff --json
npx --yes @flash_board/sdk@0.7.0 add --query auto --expect "$DIGEST"
```

Set `DIGEST` to the reviewed plan’s `digest`. For several matches, replace `auto` in both commands with a reference from `bindings`, such as `lib/reports.ts#listMembers`. [Check the supported query shapes and login rules](integrations/sdk/README.md#connect-one-reviewed-query). Use a manual binding for joins and custom metrics.

**Switch workspaces.** [Try the interactive order report](https://nexusfox88.github.io/FlashBoard/nextjs-embedded-analytics/#orders). Filter a region, open the calculation and change workspaces. The previous orders and filters disappear. Generated API routes recheck membership before returning results. [Wire up your login events](integrations/sdk/README.md#switch-users-without-keeping-the-previous-report).

**Already have an orders query?** [Run the SQLite example](examples/business-queries/). Reuse your existing functions for eight metrics, then check why a missing cost changes margin without changing revenue. Start with one chart, remove `chartId` for the full dashboard and open the permitted records behind a bar. Each request checks membership again.

[Run both engines on one Next.js app](examples/nextjs-drizzle-comparison/). Verify the 25 permitted events, then remove membership and check that both reports clear. [中文实测](https://nexusfox88.github.io/FlashBoard/zh/flashboard-vs-drizzle-cube/)

On supported Next.js starters, `add` generates a server route, a model and a React page. Run `npx --yes @flash_board/sdk@0.7.0 plan --diff` to review the policy first. Custom auth needs an explicit server binding. For saved dashboards, build with Codex or Claude Code via MCP and embed with React or an iframe.

Use your existing database connection, check membership on every request and render interactive reports in React. No separate BI server required. Try the included in-memory example with Node 24 in a new directory.

```sh
npm install @flash_board/sdk@0.7.0
node node_modules/@flash_board/sdk/demo.mjs
```

Expect 11 requests and a 30% automation rate. Select Slack for 2 requests and 100%. Revoke access and the next query returns 403.

## Built with FlashBoard

[**Relay · AI usage dashboard for React**](https://nexusfox88.github.io/FlashBoard/built-with-flashboard/) · [中文案例](https://nexusfox88.github.io/FlashBoard/zh/built-with-flashboard/) · [Try the sample](https://nexusfox88.github.io/FlashBoard/relay/) · [Standalone project](https://github.com/NexusFox88/relay-ai-usage-dashboard) · [Track usage](examples/relay/usage/) · [Next.js + PostgreSQL](https://github.com/NexusFox88/nextjs-ai-usage-dashboard#local-inference) · [Open metrics](https://nexusfox88.github.io/FlashBoard/open-metrics/)

```sh
npm create @flash_board/relay@latest my-relay
```

Use a new directory. This starts the offline sample. With Docker Compose and Ollama available, run `npm run local` in the generated project for the signed-in app.

One inference, two deliveries. Inspect why the second adds $0.00. The browser demo uses synthetic data. Run the reference app with Vercel AI SDK and PostgreSQL to send your own prompt, switch tenants and revoke a signed-in viewer’s access.

[**Chatwoot · customer orders**](integrations/chatwoot/README.md) · [中文安装指南](integrations/chatwoot/README.zh-CN.md) · [npm](https://www.npmjs.com/package/@flash_board/chatwoot)

Open an order dashboard beside the current conversation. This FlashBoard-maintained Dashboard App checks the agent’s Chatwoot access and limits PostgreSQL queries to the account and contact. Try a disposable inbox with Node 22.20+ and Docker Compose.

```sh
npx --yes @flash_board/chatwoot@0.1.0 demo
```

[**WooCommerce · sales and refunds**](integrations/woocommerce/README.md) · [中文安装指南](integrations/woocommerce/README.zh-CN.md) · [WordPress ZIP](https://github.com/NexusFox88/FlashBoard/releases/download/woocommerce-v0.1.0/flashboard-woocommerce.zip)

Give each store manager a report inside WordPress. Reconcile refunds against order dates and keep currencies separate across a multisite network. This independently maintained plugin needs WP-CLI, a read-only MySQL connection and a FlashBoard service.

[**Jira Service Management · customer SLA reports**](integrations/jsm/README.md) · [中文安装指南](integrations/jsm/README.zh-CN.md) · [Forge project ZIP](https://github.com/NexusFox88/FlashBoard/releases/download/jsm-v0.1.0/flashboard-jsm.zip)

Review completed targets, overdue clocks and missing data across a customer’s visible requests. Open the original ticket or export a filtered CSV after a fresh access check. This self-managed integration requires Forge, a service desk agent and FlashBoard.

[**Pulsix Grid · meter readings**](https://nexusfox88.github.io/FlashBoard/built-with-flashboard/#pulsix-grid) · [中文案例](https://nexusfox88.github.io/FlashBoard/zh/built-with-flashboard/#pulsix-grid) · [Merged PR #33](https://github.com/Zebrix-Group/pulsix-grid/pull/33)

When the clocks go back, two readings start at 1 a.m. Pulsix Grid [adapted the ResultView table](https://github.com/Zebrix-Group/pulsix-grid/blob/08299640c183c966d42414605ab1ad46a9d9e89b/web/MeterPanel.tsx#L81-L135) to keep both readings and their quality flags. The table shares the chart’s data and runs without a FlashBoard package or server.

## Start building

Already have a login and SQL pool? [Run queries in your application](#run-inside-your-app).

[Try your CSV, JSON or a public API](https://nexusfox88.github.io/FlashBoard/playground/#workbench) in the browser. Map fields and export a React chart that reloads from your own authorized route.

**Already have model usage events?** [Install the standalone React dashboard](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/#install) to count retries once and compare estimated costs by model. The [npm component](https://www.npmjs.com/package/@flash_board/ai-usage) needs only React.

```sh
npm install @flash_board/ai-usage@0.1.1
```

**Need a signed-in customer portal?** [Run the PostgreSQL SaaS starter](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#postgres). Sign in from two windows, switch organizations and revoke access to a dashboard that is already open.

- **Use shadcn.** Install an [AI usage dashboard for React](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/#shadcn) or a [multi-tenant dashboard for React](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#install) directly from this [GitHub registry](registry.json). Try duplicate requests and late tenant responses in the browser.
- **I have an app.** [Embed one React chart](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/#example), [add an iframe](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/#run) or [run the Next.js template](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/#run). Your backend signs access for the logged-in customer.
- **I have data.** [Browse 19 React components](https://nexusfox88.github.io/FlashBoard/components/) with your own rows, [query a saved metric](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/#query) or [try Recharts and shadcn/ui](https://nexusfox88.github.io/FlashBoard/sales-demo/). A single result can drive both a chart and a table.
- **I want to try it first.** [Switch tenants and export orders](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/#example) in the browser or run the service below. The browser sample uses synthetic data. Enforce access in your backend with the SDK or the service.

[React components](https://www.npmjs.com/package/@flash_board/react) · [Viewer client](https://www.npmjs.com/package/@flash_board/client) · [iframe controls](https://flashboard.mintlify.app/iframe-events) · [HTTP in curl, Python and Node](https://flashboard.mintlify.app/viewer-http)

## Add a chart to an existing app

For a complete business dashboard, use the [integration CLI and four presets](https://flashboard.mintlify.app/cli-workflow#start-with-a-business-dashboard). Download the archive and verify its checksum before previewing. The npm example below adds one chart.

From a trusted Next.js App Router or Vite React project with an npm lock, preview the files first. Use the npm CLI and matching 0.8.1 service. Preview and removal use the same CLI version.

```sh
npx --yes @flash_board/cli@0.8.2 add chart --demo
```

Stop here to cancel. To install, repeat with `--apply` and the reviewed digest. The new route and server adapter leave your existing pages and root lock untouched. Try Ada ($4,000), US ($2,600) and Ben ($9,000). Preview `undo` before removing anything. [Build, sign in and undo](https://flashboard.mintlify.app/cli-workflow#add-analytics-to-an-existing-app) · [Watch 38 seconds](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/#existing-app)

## Start with your own rows

Copy the [React source](https://nexusfox88.github.io/FlashBoard/components/revenue-card/) or run this in an existing shadcn project. The revenue card only needs React.

```bash
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/revenue-card.json
```

```tsx
import { RevenueCard } from "@/components/revenue-card";

<RevenueCard value={4000} period="January 2026" />;
```

Pass a dollar amount from your app. Zero displays as $0 and null as a dash. [Explore the registry](https://nexusfox88.github.io/FlashBoard/r/registry.json) · [Connect tenant-scoped queries later](https://flashboard.mintlify.app/components#connect-a-viewer)

## Run a workshop in a real app

[Vercel AI SDK 7 usage tracking](integrations/ai-sdk/README.md) records each model step in PostgreSQL. Install `@flash_board/ai-sdk` to keep workspace totals separate, deduplicate repeated deliveries and flag missing counts for reconciliation.

[AI usage dashboard for React](https://github.com/NexusFox88/nextjs-ai-usage-dashboard) pairs Next.js and PostgreSQL with Better Auth, an AI SDK callback and a tenant-scoped iframe. [Run the checks in your own GitHub repository](https://github.com/NexusFox88/nextjs-ai-usage-dashboard#try-the-dashboard-on-github) to verify the two workspace totals and download desktop and phone screenshots. GitHub Actions uses synthetic requests. No local Docker setup or model key is required.

- [Check a one-token discrepancy with Langfuse](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/#langfuse). Try the UTC cutoff in your browser, then run PostgreSQL against a disposable Langfuse project.
- [Test a Clerk organization switch](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#clerk). Use two organizations in a development instance and verify the first chart returns 403 after the switch.

[Watch the walkthrough](https://nexusfox88.github.io/FlashBoard/usage.mp4) or run `npm run verify` in the example after installing dependencies and Playwright Chromium.

[Check a retry](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/#workshop) · [Switch customers](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#workshop) · [Block a refund regression](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/#workshop) · [Hand off to a client or request an integration review](docs/DELIVERY.md)

## Start with a working dashboard

Run a template in the browser or download the React project. Each one uses synthetic data. Open the project with Node 22.20+ and run `npm ci` followed by `npm run dev`.

| Template                                                                                  | Check a result                                                                                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [SaaS revenue](https://nexusfox88.github.io/FlashBoard/templates/saas-revenue/)           | Select Pro. A $6,240 annual subscription adds $520 to monthly revenue.                                     |
| [Product analytics](https://nexusfox88.github.io/FlashBoard/templates/product-analytics/) | Move the cutoff from January 19 to January 26. Pending retention becomes a measured zero.                  |
| [AI usage](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/)                   | Eight deliveries represent seven billable requests. Verify the $19.86 total at the sample rates.           |
| [Customer portal](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/)     | Filter Ada's orders to US for $2,600. Use the separate signed-in download for access and revocation tests. |

[Watch all four in 28 seconds](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Read the calculation guides](https://nexusfox88.github.io/FlashBoard/guides.atom) · [View source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Try sample orders locally

No agent, model key or existing database is required. Use Node.js 22.20+ and Docker with Compose running. This separate SQLite example has five orders.

```sh
npx --yes @flash_board/cli@0.8.2 demo analytics-demo
cd analytics-demo/host
npm start
```

Open the printed URL. The local iframe has fixed Acme access. Verify **$4,000**, enter **US** in Country and check **$2,600**. [Follow the tutorial](https://flashboard.mintlify.app/first-dashboard) or [connect your existing login](https://flashboard.mintlify.app/embedding).

If the service fails to start, check that Docker is running. To stop the demo, press Ctrl+C in the host terminal, then run `cd ../service` and `docker compose down`. The sample data remains on disk.

| What do you need to check?                                | Run an example                                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Can an old session still read orders after a role change? | [Replay the request after revocation](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/)                   |
| Can I embed one chart in my orders page?                  | [Measure one React chart against four iframe queries](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) |
| What breaks if we change revenue?                         | [Review dependencies in Git and roll back a release](https://nexusfox88.github.io/FlashBoard/analytics-as-code/)         |

## Build a dashboard. Then change the numbers.

**Starting from PostgreSQL?** [Watch Codex embed a dashboard in 40 seconds](https://nexusfox88.github.io/FlashBoard/#codex). In the [browser sample](https://nexusfox88.github.io/FlashBoard/#try), select **United States**. Revenue changes from **$280,200** to **$105,900**. Export the filtered orders to check the total.

**Changing a shared metric?** Finance wants to subtract only settled refunds. The first draft also deducts a pending $10. The SQL runs, but the server blocks publication. [Compare both customers](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/#compare) or [run the example with Docker](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/#run).

| January revenue |   Live | Rejected draft | Verified release | Rollback |
| --------------- | -----: | -------------: | ---------------: | -------: |
| Alpha           | $1,200 |         $1,120 |           $1,130 |   $1,200 |
| Beta            |   $460 |           $455 |             $460 |     $460 |

The film condenses a guided Codex session with synthetic orders. Codex edits the metric. A separate verifier checks the ledger, and a different credential publishes. Changing the test suite invalidates the approval. The [offline replay](examples/metric-review/replay.mjs) repeats the checks without a model.

**Investigating a customer report?** [Follow a request ID across a restart](https://nexusfox88.github.io/FlashBoard/embedded-analytics-observability/). With collection enabled, the journal records the query outcome. Use the ledger to verify the amount.

## Two checks for a customer dashboard

| Your question                                                         | Run it                                                                                                                 | What to verify                                                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Can a coding agent build the dashboard without the database password? | [Scoped author and Next.js issuer](docs/AGENT_EMBEDDING.md) · [Web](https://flashboard.mintlify.app/agent-embedding)   | Creating a viewer grant as the author returns 403. The app continues to work after author access is revoked. |
| Can ECharts and a table share a single query?                         | [JavaScript SDK and React component](docs/QUERY_ANALYTICS.md) · [Web](https://flashboard.mintlify.app/query-analytics) | The first view adds one PostgreSQL aggregate. Three round trips between views add zero.                      |

[Run the Next.js + PostgreSQL tenant test](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/). Select US to see Acme’s $2,600. Switch accounts to verify the filter resets and the old session stops working.

Already have grouped rows? [Try the chart and table](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/#install-chart) or add both to a React app configured for shadcn. The component takes rows as props and works without a FlashBoard server.

```sh
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/result-switch.json
```

[Download the runnable example](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz) or inspect the [test and SQL fixture](examples/next-postgres/). The official project is [NexusFox88/FlashBoard](https://github.com/NexusFox88/FlashBoard). Its packages use the `@flash_board` scope on npm.

**Already have the data in React?** [Add a task dashboard](examples/task-analytics/) to render weekly completions, backlog and workload from authorized rows. It works locally without a database connection. [Browse the full API and guide index on GitHub](docs/README.md).

## Review dashboard changes on a pull request

[FlashBoard Analytics Checks](https://github.com/NexusFox88/flashboard-action) validates references offline. A trusted staging job can check two tenants with the same order ID. [See a real pull request](https://github.com/NexusFox88/flashboard-action/pull/1) where a pending refund changes a synthetic revenue total by $10 and breaks six checks.

## Install the Skill

From your application directory with Node.js 22.20+, select Claude Code or Codex and choose **Project** in the installer.

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Review the [security report](https://www.skills.sh/nexusfox88/flashboard/flashboard/security/snyk) before installing. Check that `npx skills list` shows `flashboard` for your agent, then start a new session. If you cancel, [use the CLI directly](https://flashboard.mintlify.app/cli-workflow) or [try sample orders](#try-sample-orders-locally).

The [Skill](skills/flashboard/SKILL.md) guides your agent. A [FlashBoard service](https://flashboard.mintlify.app/installation) runs queries. Before asking for a dashboard, [configure a read-only connection](https://flashboard.mintlify.app/quickstart) in a private `.flashboard.env` file. Keep the connection string out of chat and Git.

> Use the FlashBoard skill. Inspect the schema of my configured read-only orders source. Embed monthly revenue in this app with a country filter and CSV export. Use the tenant from our backend session. Check one month against the orders before showing the diff. Keep credentials on the server.

Want the five skills and MCP together? [Install the agent plugin](plugins/flashboard/README.md) with a private author profile. Choose one MCP launcher per workspace.

### Choose a focused workflow

[Connect your MCP client](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/) or install just one workflow. Replace the final name in the install command above. Each specialist works independently with the configured CLI or MCP server.

| Task                                                     | Skill                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Build an interactive dashboard and mount it in an iframe | [flashboard-embedded-analytics](skills/flashboard-embedded-analytics/SKILL.md) |
| Add a saved chart to a React page                        | [flashboard-react-chart](skills/flashboard-react-chart/SKILL.md)               |
| Check row restrictions, logout and export access         | [flashboard-multi-tenant](skills/flashboard-multi-tenant/SKILL.md)             |
| Preview a metric change and inspect dependencies in Git  | [flashboard-analytics-as-code](skills/flashboard-analytics-as-code/SKILL.md)   |

## Choose an npm package

| What you want to build                        | Install                                                                  | Example                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| One chart in a React 19 page                  | [@flash_board/react](https://www.npmjs.com/package/@flash_board/react)   | [Filter a chart from your toolbar](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) |
| A custom chart or table with tenant isolation | [@flash_board/client](https://www.npmjs.com/package/@flash_board/client) | [Compare ECharts with a table](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/)  |
| A CI check for dashboard JSON                 | [@flash_board/schema](https://www.npmjs.com/package/@flash_board/schema) | [Review a metric change in Git](https://nexusfox88.github.io/FlashBoard/analytics-as-code/)           |
| A local demo or a dashboard built in code     | [@flash_board/cli](https://www.npmjs.com/package/@flash_board/cli)       | [Connect an MCP client](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/)              |

## Embed customer-facing analytics in Next.js

[Try Recharts and shadcn/ui](https://nexusfox88.github.io/FlashBoard/sales-demo/) with synthetic data. [Run the Supabase starter](https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/) to compare tenant totals against PostgreSQL and test a removed membership.

[Compare FlashBoard, Metabase and Superset](https://nexusfox88.github.io/FlashBoard/open-source-embedded-analytics/) · [Embed API by task](https://flashboard.mintlify.app/api#embed-api-by-task)

[Run team analytics with a real Next.js login](https://github.com/NexusFox88/saas-starter/tree/flashboard-activity). This FlashBoard-maintained fork of the Next.js SaaS Starter uses its existing PostgreSQL activity log and team roles. Compare two owners, then demote one and verify the next request returns 403.

[Run the PostgreSQL example](examples/next-postgres) to compare two ways to show the same revenue metric in React.

- [Next.js App Router and an iframe](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/). Switch from Acme to Beta, watch revenue change from $4,000 to $9,000 and replay the old session. FlashBoard enforces row-level security at query time.
- [Headless embedded analytics with ECharts](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/). Use one grouped result for a chart and a table. The browser test counts requests as you switch views.

## Should you build this yourself?

For one chart behind an existing login, we would start with direct SQL. Codex wrote 95 nonblank adapter lines for SQLite and 171 for FlashBoard. Both passed the same 33 checks per path. Changing revenue after refunds touched two SQL expressions or one saved chart field. A shared SQL view could also centralize the edit.

[Watch the 36-second comparison](https://nexusfox88.github.io/FlashBoard/build-vs-embed/#watch) · [Run both implementations](examples/build-vs-embed/README.md) · [Inspect the measurements](examples/build-vs-embed/results.json)

Want to help us measure first-time setup? We’re looking for five independent projects using Claude Code or Codex. [Volunteering for the study](https://github.com/NexusFox88/FlashBoard/issues/3) is optional.

## Give your agent the analytics plumbing

| You ask for…                         | FlashBoard supplies…                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| “Use our real data.”                 | Connector discovery, catalog inspection and bounded, validated queries.                                  |
| “Make this useful.”                  | Saved metric, line, bar and table charts with filters, responsive layouts and CSV export.                |
| “Put it in our app.”                 | An iframe renderer, React components and a generated host with session renewal and status notifications. |
| “Each customer sees their own data.” | Backend-issued sessions and enforced row policies derived from your application's verified identity.     |

Use the CLI, TypeScript SDK or a coding agent to author dashboards. FlashBoard runs the queries and renders the result. Your application owns login and permissions. There is no internal model subscription to configure.

Connect your agent through the Skill, JSON CLI, typed API or [stdio MCP](docs/MCP.md). They share the same query engine and permissions. FlashBoard does not run its own model.

## Model once. Explore inside your app.

- **Define the numbers.** Turn a read-only [SQL query](docs/SQL_AUTHORING.md) into a dataset, then define reusable [semantic metrics](docs/SEMANTIC_VIEWS.md), ratios and calculations. Discover existing metrics before creating another definition.
- **Let customers explore.** Share filters across charts, compare periods, drill into categories and permitted source rows, and undo selections. The same tenant policy applies to the iframe, React renderer and CSV.
- **Publish deliberately.** Preview related model and dashboard edits in a draft, check dependencies, publish together and roll back the component. Required version conditions prevent an agent from silently overwriting another author's work.
- **Explain and diagnose.** [Explain a number](https://flashboard.mintlify.app/explanations) and [follow its request across restarts](https://flashboard.mintlify.app/query-runtime#collect-operations). In 0.8.1, select a current or previous value, trace the saved formula to a release and verify a result against an unchanged snapshot.

[SQL datasets](docs/SQL_AUTHORING.md) · [Semantic views](docs/SEMANTIC_VIEWS.md) · [Exploration](docs/DRILLDOWN.md) · [Publish and roll back](docs/RELEASE_WORKFLOW.md) · [Diagnose queries](docs/QUERY_RUNTIME.md)

## Drive the dashboard from your app

```sh
npx --yes @flash_board/cli@0.8.2 demo-controls comparison-demo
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

[Watch a 30-second review](https://nexusfox88.github.io/FlashBoard/analytics-as-code/#watch) · [Run the example](examples/reviewed-metrics/README.md)

Codex changes Revenue from gross to net. The plan flags two dashboards. Acme’s private draft shows **$3,700** while live stays at **$4,000**. Edit a chart after review and the publisher refuses the old approval. A fresh review publishes both dashboards together. Rollback restores $4,000 without touching the refunds.

**In 0.8.1** · [Explain one chart value](https://flashboard.mintlify.app/explanations#inspect-a-single-data-point). Compare the current and previous periods, look up the formula by request ID and verify the exact selection on a sealed snapshot.

**In 0.7.0** · [Trace a request across restarts](https://flashboard.mintlify.app/query-runtime#collect-operations). Follow query outcomes, releases and access changes from your own collector. Events omit raw SQL, tokens and filter values. Collection starts disabled.

**In 0.6.0** · [Run the protected refund example](examples/metric-review/README.md). Check which charts change, compare two tenants and two roles, and see the service block an outdated approval through CLI, MCP and HTTP. [Embed a lightweight React chart](https://flashboard.mintlify.app/react-embedding#embed-a-lightweight-chart) for a host-controlled chart.

[Configure private previews](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change) · [CLI commands](https://flashboard.mintlify.app/cli#review-analytics-in-git) · [Upgrade](docs/UPGRADE.md)

## Where FlashBoard fits

![FlashBoard agentic BI architecture](docs/brand/architecture.svg)

Your team defines the analytics in code, with or without a coding agent. FlashBoard runs the queries and serves the interactive view. Your application backend remains responsible for identity and row permissions.

## Built to fit your stack

**Which databases can I connect?** Start with the [database setup directory](https://flashboard.mintlify.app/data-sources): PostgreSQL, MySQL, MariaDB, TiDB, StarRocks, Doris, ClickHouse, Trino, SQL Server, SQLite and DuckDB, with per-engine configuration and explicit support boundaries.

Use the [published npm packages and AMD64/ARM64 containers](docs/REGISTRY_INSTALL.md), or develop from source. The default container includes PostgreSQL, SQLite and DuckDB drivers; additional connector profiles and native adapters cover more systems. Check the [connector matrix](docs/CONNECTORS.md) and verify the actual workload—an installed driver is not a promise that every database feature works.

**The default image supports SQL datasets** on PostgreSQL, SQLite and DuckDB. Your agent can validate SQL, save a dataset, define reusable metrics and embed the result through the same CLI or MCP connection. See [SQL setup](docs/SQL_AUTHORING.md) for supported routes and identity parameters.

**Developer guides** · [MCP Registry setup](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/) · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Keep SQL datasets, metrics and dashboards with your application. Inspect a read-only plan, preview under a test tenant, apply the reviewed revision once and roll back the whole release.

**[Check your numbers](https://flashboard.mintlify.app/analytics-tests)** · Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`.

**Before you ship** · [Check the release evidence](https://github.com/NexusFox88/FlashBoard/releases/download/v0.8.1/release-evidence.json) · [Plan an upgrade](docs/UPGRADE.md)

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
