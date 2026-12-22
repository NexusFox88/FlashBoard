# From a question to an embedded dashboard

FlashBoard gives your coding agent an analytics workflow: inspect a real source, verify queries, save interactive charts and embed them in your app. You bring the agent and the data.

Want to see the result first? [Open the interactive demo](https://nexusfox88.github.io/FlashBoard/). It runs entirely in your browser with sample data; it does not connect a database or run an agent.

Want a guided example before using your own data? Follow [Your first embedded dashboard](FIRST_DASHBOARD.md), using a real SQLite database with synthetic orders.

Already have a filter bar? [Try the host toolbar](FIRST_DASHBOARD.md#compare-from-the-host-toolbar) to see how a market and date change updates one chart while the fixed KPI stays put.

For an existing order page, ask the agent to [connect an order action and private return link](EMBEDDING.md#open-an-order-from-a-dashboard-row). Include one allowed order and a different tenant’s order in the acceptance test.

## 1. Install the Skill

In your application's project directory, with Node 22.20+:

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Select your coding agent in the installer. The repository includes the [Skill instructions](../skills/flashboard/SKILL.md), focused setup/embedding references and a configuration-loading helper. Reload your agent session if it does not discover newly installed skills.

## 2. Make your data available privately

First [choose your database](DATA_SOURCES.md). Each recipe lists its image profile, connection URI, access requirements and verification steps.

You need a read-only account for the data system you want to query. Put its connector URI in a private .flashboard.env file in your application directory:

```dotenv
FLASHBOARD_CONNECTION_STRING=your-read-only-connector-uri
```

Add .flashboard.env to .gitignore and restrict its permissions (chmod 600 .flashboard.env). Never paste credentials into a prompt. You can instead provide the variable through your agent's execution environment. Tell the agent the configuration path, not the secret.

For a new local service, have Docker Engine with Compose running. The agent installs the published CLI and generates a version-pinned container deployment. If you already have FlashBoard, supply FLASHBOARD_URL and FLASHBOARD_ADMIN_TOKEN in that private configuration; the agent should reuse it. [Direct installation instructions](REGISTRY_INSTALL.md) are available if you prefer to provision the service yourself.

Database addresses are resolved by the service, not the browser. A container cannot reach your laptop's database through localhost; file databases need service-side mounts. The Skill guides the agent through these checks. See [connector coverage](CONNECTORS.md) for profiles and tested capabilities.

## 3. Ask for the result

Paste this into your coding agent and adapt the business question:

> Use the flashboard skill. My read-only source is configured in .flashboard.env. Build a dashboard showing monthly revenue, orders and revenue by country. Inspect the actual schema before choosing fields, verify the queries, and embed the saved dashboard in this application. Include country filtering and CSV export. Reuse my application's authentication and derive row permissions on the backend. If the service is missing, provision it locally with the published container. Keep credentials and session URLs out of output and committed files.

If your app has no authentication yet, ask for a **local preview** instead. The generated host binds to loopback and uses a fixed explicit policy; it is not a public multi-user application.

The agent should hand back:

- A working local or application URL and the saved dashboard ID.
- The actual source/schema used and a verified query result comparison.
- Working filtering, chart details and CSV export.
- An embedded view with session renewal; for tenant data, evidence that excluded rows remain excluded.
- Changed files and any deployment or authentication work still needed.

A dashboard definition alone is not completion. Open the embedded view and try changing a filter. If the agent stops early, ask it to continue the Skill's verification steps.

## Extend your existing app

Choose the smallest integration that gives your customers the controls they need. You can paste one of these requests into your coding agent after the first dashboard works.

### Add one revenue card

> Put the [saved revenue card](EMBEDDING.md#put-one-chart-in-a-react-page) on our customer page. Use the current login, match our theme and show that only the selected chart runs. Verify with a second account.

### Keep our chart library

> Render the same metric with [our existing chart library](EMBEDDING.md#use-your-own-chart-library). Check the authorized catalog. Compare the total and two groups with known results. Reject an unapproved grouping. Switch to a table without another query.

### Review a change before shipping

> [Pull definitions](reference/CLI.md#review-analytics-in-git) from our test service into a clean directory. Show which dashboards would change if we updated this metric. Validate locally, run a read-only plan and open a [private preview](RELEASE_WORKFLOW.md#preview-and-promote-a-git-change). Keep the session out of Git and stop before applying.

A private preview needs a server rule, test-only data and a scoped developer credential. Your publisher should compare the live and draft numbers against the same source before approving the review digest.

## What gets installed?

The Skill is a small set of instructions, references and a Node helper. The helper reads private project configuration without executing it as shell code, then invokes the installed @flash_board/cli@0.4.0. It does not bundle a model or a database service.

For real analytics, the published FlashBoard service executes queries and serves the renderer. Your agent authors resources through JSON CLI/API operations; your application's backend issues short-lived embed sessions. The browser never needs database or admin credentials.

The current release is a developer preview. Review [readiness](PRODUCT_READINESS.md) and [deployment](DEPLOYMENT.md) before exposing it publicly. For command-level details, use the [agent reference](AGENT.md).
