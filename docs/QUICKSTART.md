# From a question to an embedded dashboard

Build customer dashboards with Claude Code or Codex. Embed with React or an iframe, keep your existing login and review changes in Git.

**Already have a Next.js or Vite app?** [Preview a chart, install the route and undo it](CLI_WORKFLOW.md#add-analytics-to-an-existing-app). This workflow needs no Skill or model key.

Choose [a first dashboard with SQLite](FIRST_DASHBOARD.md) to build from scratch or [a Next.js customer portal](AGENT_EMBEDDING.md) to test a login change against PostgreSQL.

**Try the dashboard** in the [browser sample](https://nexusfox88.github.io/FlashBoard/#try). Select United States to filter $280,200 down to $105,900. No setup required.

**No database yet?** [Run the five-order SQLite tutorial](FIRST_DASHBOARD.md) with Docker Compose. The local iframe shows Acme only. Check $4,000 before filtering and $2,600 for US.

Use the steps below for your own application and read-only orders database.

## 1. Install the Skill

In your application's project directory, with Node 22.20+:

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Select Claude Code or Codex, choose **Project**, then review the [security report](https://www.skills.sh/nexusfox88/flashboard/flashboard/security/snyk) and the [Skill instructions](../skills/flashboard/SKILL.md). If you see a warning you cannot resolve, cancel. You can [use the CLI directly](CLI_WORKFLOW.md) or [try the local sample](FIRST_DASHBOARD.md) without installing a Skill.

Check the result in the same application directory.

```sh
npx skills list
```

Look for `flashboard` under your selected agent. A cancelled install can exit successfully without installing anything. If the Skill is missing, stop here and check the selected project and agent. If present, open a new agent session before continuing.

## 2. Make your data available privately

First [choose your database](DATA_SOURCES.md). Each recipe lists its image profile, connection URI, access requirements and verification steps.

You need a read-only account for the data system you want to query. Put its connector URI in a private .flashboard.env file in your application directory:

```dotenv
FLASHBOARD_CONNECTION_STRING=your-read-only-connector-uri
```

Add .flashboard.env to .gitignore and restrict its permissions (chmod 600 .flashboard.env). Never paste credentials into a prompt. You can instead provide the variable through your agent's execution environment. Tell the agent the configuration path, not the secret.

For a new local service, [install the CLI and service](REGISTRY_INSTALL.md) with Docker Compose in your application project. If you already have FlashBoard, configure the origin and a [scoped service credential](SERVICE_CREDENTIALS.md) privately. The Skill runner’s `config-status` command checks credential presence without displaying any values.

Database addresses are resolved by the service, not the browser. A container cannot reach your laptop's database through localhost; file databases need service-side mounts. The Skill guides the agent through these checks. See [connector coverage](CONNECTORS.md) for profiles and tested capabilities.

## 3. Ask for the result

Paste this into your coding agent and adapt the business question:

> Use the FlashBoard skill. Inspect the schema of my configured read-only orders source. Embed monthly revenue in this app with a country filter and CSV export. Use the tenant from our backend session. Check one month against the orders before showing the diff. Keep credentials on the server.

If the service is missing and you want local setup, explicitly ask your agent to install the published CLI and provision the service with Docker Compose. Use the [profile for your database](DATA_SOURCES.md).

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

The Skill is a small set of instructions, references and a Node helper. The helper reads private project configuration without executing it as shell code, then invokes the installed @flash_board/cli@0.8.1. It does not bundle a model or a database service.

For real analytics, the published FlashBoard service executes queries and serves the renderer. Your agent authors resources through JSON CLI/API operations; your application's backend issues short-lived embed sessions. The browser never needs database or admin credentials.

Review [deployment requirements](PRODUCT_READINESS.md) and [deployment](DEPLOYMENT.md) before exposing it publicly. For command-level details, use the [agent reference](AGENT.md).
