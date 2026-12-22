# Flashboard agent guide

For the standard installation and generated host workflow, start with [GETTING_STARTED.md](GETTING_STARTED.md). The sales commands below are an optional worked example.

Flashboard gives a coding agent a typed HTTP client and a JSON CLI for discovering supported database tables, registering explicit datasets, running bounded queries, and persisting dashboards. Run these commands from this repository. You supply Claude/Codex or another agent; this product does not host an LLM, run an autonomous agent, or require an internal agent runtime. An optional stdio MCP adapter exposes the same service operations. Automated tests exercise its interfaces and real database flow; the separate Codex run below also records actual agent use.

## Start the local service

Use Node 22+ and a supported database. This optional source-checkout walkthrough uses PostgreSQL; see [connector coverage](CONNECTORS.md) for other runtimes and engines. For a new development instance:

```sh
npm ci
npm run build
npm run setup
npm start
```

Setup writes private, independent secrets to .env once. If .env already exists, preserve it and skip setup; do not regenerate CONNECTION_KEY on restart. The compiled service serves API and UI together at http://localhost:4170. For an existing deployment use its configured API and renderer origins. See [deployment](DEPLOYMENT.md) for persistence, backup and rotation, and [frontend development](GETTING_STARTED.md#1-run-a-flashboard-instance) if you intentionally need a separate Vite process.

The commands below run from the source checkout and explicitly load its .env using Node. Installed CLI users should follow [standard onboarding](GETTING_STARTED.md) and provide FLASHBOARD\_\* settings through their agent's execution environment. Never put secrets in prompts. The studio's administrator controls require the admin token; keep it private.

## Database → dashboard

Prepare a dedicated PostgreSQL database, apply `examples/sales.sql` using its owner, and provision a separate login with `CONNECT` on that database, `USAGE` on `public`, and `SELECT` on `public.sales`. Set `PG_CONNECTION_STRING` to that login's connection URI through your secret manager or local environment. The sample needs the actual table; it does not substitute mock query responses.

```sh
psql "$FIXTURE_OWNER_URL" -f examples/sales.sql
node --env-file=.env --import tsx examples/create-sales-dashboard.ts > /tmp/flashboard-sales-result.json
```

The script registers a connection, tests it, discovers `public.sales`, explicitly registers `id`, `country`, `month`, and `revenue`, runs a revenue query, then saves a dashboard with a country revenue bar chart, monthly revenue line chart, sales table, and country filter. Its JSON output contains public connection metadata, the dataset, query results, and persisted dashboard. It never outputs the PostgreSQL URI or admin token. Running it again creates new records rather than silently replacing an existing dashboard.

To perform the same workflow step by step, use the CLI below. `jq` is only used to compose JSON and extract IDs. Direct Node invocation loads .env and avoids npm banners, so stdout stays parseable. Set `umask 077` before writing local result files; use fresh paths and keep query results private.

```sh
node --env-file=.env --import tsx packages/cli/src/index.ts health
# Stream the credential from the environment, avoiding it in a JSON file or argv.
node -e 'process.stdout.write(JSON.stringify({name:"Sales database",connectionString:process.env.PG_CONNECTION_STRING}))' \
  | node --env-file=.env --import tsx packages/cli/src/index.ts connections create - > /tmp/connection.json
export CONNECTION_ID="$(jq -r .id /tmp/connection.json)"
node --env-file=.env --import tsx packages/cli/src/index.ts connections test "$CONNECTION_ID"
node --env-file=.env --import tsx packages/cli/src/index.ts catalog "$CONNECTION_ID"
jq -n --arg id "$CONNECTION_ID" '{name:"Sales",connectionId:$id,schema:"public",table:"sales",columns:["id","country","month","revenue"]}' \
  | node --env-file=.env --import tsx packages/cli/src/index.ts datasets create - > /tmp/dataset.json
export DATASET_ID="$(jq -r .id /tmp/dataset.json)"
jq -n --arg id "$DATASET_ID" '{datasetId:$id,dimensions:["country"],metrics:[{field:"revenue",op:"sum",as:"revenue"}],limit:10}' \
  | node --env-file=.env --import tsx packages/cli/src/index.ts query -
node --env-file=.env --import tsx packages/cli/src/index.ts example "$DATASET_ID" > /tmp/dashboard.json
node --env-file=.env --import tsx packages/cli/src/index.ts dashboard validate /tmp/dashboard.json
node --env-file=.env --import tsx packages/cli/src/index.ts dashboard create /tmp/dashboard.json > /tmp/saved-dashboard.json
export DASHBOARD_ID="$(jq -r .id /tmp/saved-dashboard.json)"
node --env-file=.env --import tsx packages/cli/src/index.ts dashboard get "$DASHBOARD_ID"
node --env-file=.env --import tsx packages/cli/src/index.ts dashboard list
```

Open `http://localhost:4170`, load the saved dashboard, and preview it. Changing country to `US` must update all three charts. Chart table drilldown shows the chart's returned result rows, rather than fetching unbounded source rows. Clear the filter to see the full allowed dataset again. `dashboard update <id> <file|-> --if-version OBSERVED_VERSION` replaces an existing spec. `dashboard validate` checks JSON structure locally; creating/updating checks its dataset references on the server.

Every CLI command returns one JSON value on stdout. Failures return `{ "error": { "code": "…", "message": "…", "details": … } }` on stderr with exit code 1. Optional details depend on the failure. Inspect codes and correct inputs rather than scraping prose. `help` returns machine-readable usage. `init <new-directory>` writes a generic host starter and agent instructions, refuses existing directories, and does not generate secrets or provision a database.

## Embed authorization

Mint tokens only in a trusted backend using the admin client. Derive row restrictions from your authenticated application user's authorization. Do not accept arbitrary tenant/country restrictions from the browser and forward them to the mint endpoint. Tokens grant read access to one persisted dashboard, expire in at most one hour (default 15 minutes), and carry row restrictions applied to every chart. Every restricted field must exist in every chart dataset.

```ts
// Your backend, after authenticating the application user:
import { createClient } from "@flash_board/client";
const admin = createClient({
  baseUrl: "http://localhost:4170",
  token: process.env.ADMIN_TOKEN!,
});
const session = await admin.createEmbed(dashboardId, {
  expiresIn: 900,
  // Exact origins, with no trailing slash or path.
  allowedOrigins: ["https://app.example.com", "https://charts.example.com"],
  rowFilters: [{ field: "country", op: "eq", value: "US" }],
});
// Return only session to your authenticated frontend. Never return admin credentials.
```

For a local preview mint using:

```sh
printf '%s' '{"expiresIn":900,"allowedOrigins":["http://localhost:4170"],"rowFilters":[{"field":"country","op":"eq","value":"US"}]}' \
  | node --env-file=.env --import tsx packages/cli/src/index.ts embed "$DASHBOARD_ID" -
```

The returned token and URL are intentionally sensitive bearer credentials. Keep this command output out of shared logs. Connection passwords and admin credentials are never CLI output. Origins add a browser restriction; they do not replace possession of the token. Token allowedOrigins is separate from parent framing. Configure EMBED_PARENT_ORIGINS on the Flashboard deployment to restrict which parent sites may frame the renderer; see DEPLOYMENT.md. For an iframe, API requests originate from the Flashboard iframe's origin, so allow `https://charts.example.com`. For a React embed in your application, allow `https://app.example.com`. Include only origins actually needed.

```tsx
// Frontend: session comes from your authenticated backend.
<iframe
  src={session.url}
  title="Sales dashboard"
  style={{ width: "100%", height: 800, border: 0 }}
/>
```

Configure `PUBLIC_APP_URL` to the deployed Flashboard frontend. The iframe URL carries its token in the fragment; the embed page reads it and clears the fragment. A reload needs a fresh session URL from the parent application.

```tsx
import { EmbeddedDashboard } from "@flash_board/react";
import "@flash_board/react/styles.css";
// baseUrl is the API origin or a same-origin proxy; never give this component ADMIN_TOKEN.
<EmbeddedDashboard
  dashboardId={dashboardId}
  baseUrl="https://charts.example.com"
  token={session.token}
/>;
```

For direct React rendering, allowedOrigins must include the application document origin that makes API requests, rather than a separate iframe renderer origin. The application must renew the token prop before expiry; EmbeddedDashboard does not schedule renewal. See the [React package guide](../packages/react/README.md).

The [client package guide](../packages/client/README.md) covers backend session issuance, scoped Node/browser clients and failure handling.

For custom rendering, `createClient({baseUrl, token})` also accepts a token getter for refreshed credentials. `getDashboard(id)` uses `POST /api/dashboards/:id/read` so same-origin browser requests include the Origin header required for scoped tokens. It and `queryChart(id, chartId, filters)` accept scoped tokens; direct `query()` and administrative operations require admin credentials. User filters combine with saved chart filters and signed row restrictions using AND; clearing a UI filter cannot remove authorization restrictions. Refresh sessions through your backend before expiry. Updating a dashboard invalidates its existing embed sessions; mint new sessions after publishing an update. Use HTTPS and explicit deployment/proxy configuration for cross-origin requests.

## Boundaries and operations

Queries use registered datasets, structured dimensions/metrics/filters, a maximum of 1,000 rows, connector-specific timeouts and read-only execution. No arbitrary SQL or generated code is accepted. Database grants are still essential: run a dedicated read-only database account with access limited to the intended reporting tables.

This preview uses single-writer metadata with JSON or SQLite storage. Scoped service credentials, asset history/audit, individual/login-group session revocation, backup/restore and offline key rotation are implemented. Customer membership remains in the host app; HA, external audit export and online encryption-key rotation remain outside the implementation. See [preview limitations](PRODUCT_READINESS.md).

Your application supplies authentication and trusted tenant policy; deployment supplies TLS, appropriate ingress/rate limits and monitoring. Per-process admission bounds do not replace identity-aware quotas. Review [product readiness](PRODUCT_READINESS.md) before rollout. All four packages ship compiled JavaScript, types and standalone guides; verified CI preview bundles are downloadable as described in [releasing](RELEASING.md). Public npm packages and AMD64/ARM64 containers are available at version 0.4.0; see [published installation](REGISTRY_INSTALL.md).

Run `npm run typecheck`, `npm run build`, and `npm test` for the implemented checks. See [TESTING.md](TESTING.md) for the isolated PostgreSQL fixture and browser checks. Passing these checks establishes product-interface behavior, not that an external agent independently authored a dashboard during evaluation.

## Agent workflow verification

Connection maintenance: use `flashboard connections update ID private-update.json` with a name and/or connectionString. Credential replacement validates existing dataset relations/columns and revokes affected embed sessions. Reissue sessions afterward. See CONTRACT.md for error codes and concurrency behavior.

Discover installed backends with `flashboard connectors` before connecting. Set FLASHBOARD_CONNECTION_STRING for the selected adapter, rather than assuming PostgreSQL. See CONNECTORS.md for actual support. Use `datasets update ID file|- --if-version OBSERVED_VERSION` with a complete DatasetInput to maintain an existing dataset; inspect DATASET_IN_USE dependencies and reissue sessions after source/field changes.

Before authoring against an existing connection, run `flashboard connections connector ID` and inspect its capabilities, then read its catalog. Choose only supported aggregates, time grains and filter operators; respect maxRows explicitly when lower than 1000. A null capability declaration means unknown, not unlimited support. UNSUPPORTED_QUERY details explain which operations need revision; never remove tenant restrictions to work around an unsupported filter.

Use `flashboard schema query` and `flashboard schema dashboard` to fetch the running service’s input formats. After inspecting connector capabilities and catalog, run `query validate query.json` and `dashboard check dashboard.json` before execution/persistence. Fix structured errors, then execute a bounded real query to verify types, access and results. Preflight neither executes SQL nor proves source availability. Offline `dashboard validate` checks the document only.

For rankings and time series intended to work across databases, inspect nullOrdering and explicitly set `orderBy[].nulls` to first or last. Add a stable tie-breaker where equal sort keys affect limited results. Native null order is retained when the option is omitted.

Use count_distinct with a field for unique entity counts. Use aggregateFilters on metric aliases for thresholds after grouping; keep row selection in filters. Inspect the adapter’s aggregateFiltering flag and aggregate list first. Never move signed tenant restrictions into aggregateFilters; row authorization must apply before aggregation.

When editing an existing dashboard, read its current definition and updatedAt, then pass `--if-revision UPDATED_AT` to dashboard update. On REVISION_CONFLICT, reload and merge changes deliberately; never retry the old full document with a freshly substituted revision. Keep id/createdAt/updatedAt out of the input definition.

When a saved dataset stops working or the source schema changes, run `flashboard datasets check ID`. Inspect status, missingColumns, availableColumns and dependentDashboards. A drifted diagnostic still exits zero; database failures are separate errors. Review repairs with dataset update and dashboard preflight, then run a bounded query. Do not auto-register new columns or remove tenant restrictions to make a check pass.

## Embed one chart in a React page

For one saved chart, use `MetricCard`, `Chart` or `DataTable`. Import `@flash_board/react/styles.css`. Sign the exact app origin on the backend. Refresh the token and remount on login change. Check the first mount makes one chart query at both widths. Never use chart selection to restrict access. [Guide](https://flashboard.mintlify.site/embedding#put-one-chart-in-a-react-page).

## Use your own charts with governed metrics

Read `analyticsCatalog` before using `queryAnalytics`. Restrict the signed view, metrics, dimensions, filters and time grains. Verify totals against the saved chart and deny an out-of-scope field. Reuse results across renderers. A fixed chart filter does not constrain new groupings. [Guide](https://flashboard.mintlify.site/embedding#use-your-own-chart-library).

## Review and deploy analytics from Git

Use `pull` in a clean directory, `validate` offline and `plan` against the mapped environment. Check both changed and affected assets. Keep the preview URL private. Require review before applying. Stop on drift and re-plan without overwriting local changes. Verify the published and restored totals. [Guide](https://flashboard.mintlify.site/releases#preview-and-promote-a-git-change).
