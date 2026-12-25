# CLI authoring and maintenance

Claude Code and Codex can use the FlashBoard CLI directly. This path works without an installed Skill. To try five sample orders before connecting your database, [run the local tutorial](FIRST_DASHBOARD.md).

## Install in your app

With Node.js 22.20+ in your application directory, install the CLI and confirm the version.

```sh
npm install @flash_board/cli@0.7.0
npx --no-install flashboard version
```

Use a running FlashBoard service or [deploy the published container](REGISTRY_INSTALL.md). If you have already installed the CLI, start with the deployment command.

## Before authoring

Supply `FLASHBOARD_URL` and a [scoped service credential](SERVICE_CREDENTIALS.md) in `FLASHBOARD_TOKEN` through the CLI process environment. For a new source, supply `FLASHBOARD_CONNECTION_STRING` for the [read-only connector](DATA_SOURCES.md). The CLI does not load `.flashboard.env` automatically. Use your project's private environment injection. Keep values out of prompts, browser variables, logs and Git.

```sh
npx --no-install flashboard doctor
npx --no-install flashboard connections list
```

The doctor checks service health, connectors and schemas. Verify the database separately. Reuse a registered connection ID when possible. If you want the agent to continue, give it this task.

> Use the installed FlashBoard CLI without a Skill. Check the service with doctor. Inspect the read-only orders source, validate the query and reconcile one month of revenue. Embed the dashboard with a country filter and CSV export. Derive tenant access from our backend session. Keep credentials on the server.

For a new source, ask the operator to register it with a credential authorized for connection creation. A credential limited to existing connections cannot do this. The operator can then grant access to the new ID.

```sh
npx --no-install flashboard connect "Reporting"
```

Save the connection ID from JSON stdout. `connect` registers before testing: on CONNECTION_SETUP_INCOMPLETE, resume using the returned ID instead of creating another connection. Run `connections list` when a create response was lost. Names are not unique identifiers.

```sh
npx --no-install flashboard connections connector CONNECTION_ID
npx --no-install flashboard connections test CONNECTION_ID
npx --no-install flashboard catalog CONNECTION_ID
```

Database addresses and file paths are resolved on the FlashBoard server. Inspect the actual catalog before choosing fields. A listed connector or installed driver does not prove access to a source. Unknown capability metadata requires a bounded real check, not an assumption of support.

## Create a dataset and verify a query

[Example authoring files](../examples/workflow/) illustrate a sales-shaped dataset; they do not create a database or match arbitrary schemas automatically. Copy them into your project, replace every REPLACE\_\* value, and adapt schema/table/column names to your real catalog. The `public.sales` example is illustrative, not a required backend layout. Keep credential-free definitions in version control.

Dataset `columns` is an explicit allowlist. Include fields required by the host's row policy even if they are not plotted. For joins, use the [registered join contract](CONTRACT.md#registered-joins); include tenant keys in ON when business IDs repeat across tenants.

```sh
npx --no-install flashboard schema dataset
npx --no-install flashboard datasets create dataset.json
npx --no-install flashboard datasets check DATASET_ID
npx --no-install flashboard query validate query.json
npx --no-install flashboard query query.json
```

Replace the query's datasetId with the returned ID. Preflight checks shape and registered fields without executing SQL. The actual query checks source types, permissions and operation support. Compare totals to a known source result. Inspect `truncated`; do not treat a limited result as a full dataset export.

## Create an interactive dashboard

Choose metric for one value, table for details, bar for category comparisons and line for ordered time series. Add explicit ordering for lines and paginated tables. Bar/line charts can have up to eight series sharing one axis; use compatible units. Define exposed filters deliberately. A filter control changes a query, not a user's authorization.

```sh
npx --no-install flashboard schema dashboard
npx --no-install flashboard dashboard validate dashboard.json
npx --no-install flashboard dashboard check dashboard.json
npx --no-install flashboard dashboard create dashboard.json
npx --no-install flashboard dashboard get DASHBOARD_ID
```

`validate` is offline shape validation; `check` uses server metadata without SQL execution. Create returns the dashboard ID and updatedAt revision. Layout uses a twelve-column grid with spans from 3 through 12; cards stack on narrow screens. See [layout](CONTRACT.md#declarative-dashboard-layout), [series](CONTRACT.md#multi-series-charts) and [query contracts](CONTRACT.md) for complete formats.

The studio at the service's public origin provides manual authoring/preview. The saved dashboard, not the preview's local state, is what embed sessions read. There is no freeform drag-and-drop layout editor.

## Embed in your project

Generate the host with `flashboard init analytics-host` and follow its README. Configure its API address, browser-visible renderer origin, dashboard ID, backend admin credential and explicit policy. The origin relationships are:

| Setting                  | Example                                       | Used by                             |
| ------------------------ | --------------------------------------------- | ----------------------------------- |
| PUBLIC_APP_URL           | https://analytics.example.com                 | FlashBoard when creating embed URLs |
| FLASHBOARD_IFRAME_ORIGIN | https://analytics.example.com                 | Host and token Origin policy        |
| FLASHBOARD_URL           | http://flashboard:4170 or a public API origin | Host backend calling the API        |
| HOST_ORIGIN              | https://app.example.com                       | Host request validation             |
| EMBED_PARENT_ORIGINS     | ["https://app.example.com"]                   | FlashBoard HTML framing policy      |

For the local starter, use its exact HTTP loopback origins. For your deployed app, put session creation behind your authentication and derive row restrictions from trusted user identity. The starter's fixed policy is only a local integration scaffold. `[]` explicitly grants all rows. Every chart dataset must expose the restricted fields.

Use the generated authenticated-session.mjs when integrating with an existing backend that supports Web Request/Response. Its [integration example](../packages/cli/templates/README.md#integrate-an-existing-authenticated-backend) shows verified login, current dashboard permissions and explicit row restrictions. The application supplies those callbacks; the adapter does not provide accounts or a login provider. Browser JSON is not accepted as an authorization policy.

Keep a stable iframe element and update its src on renewal. The renderer validates the new token and preserves filters/panels for the same dashboard path. Do not use the token-bearing URL as a React key. The generated host handles automatic renewal and bounded retries; raw `<iframe>` markup alone does not. A full page reload resets local interaction state.

On logout or user switching, proactively clear/unmount the iframe. The generated host also clears it on session endpoint HTTP 401/403 and waits for explicit retry. Transient network/5xx failures retain the current frame during bounded retries. Login removal prevents new sessions but does not revoke copied existing bearer tokens; use a short expiry and, when intended, dashboard-wide revocation. There is no individual-token revocation.

Use [GETTING_STARTED](GETTING_STARTED.md#4-configure-the-iframe-host-or-adapt-your-existing-app) for setup and [deployment](DEPLOYMENT.md#restrict-iframe-parent-websites) for framing. A React component embedding alternative is documented in [AGENT.md](AGENT.md); database credentials remain on the server in either case.

## Modify an existing dashboard safely

```sh
npx --no-install flashboard dashboard get DASHBOARD_ID
npx --no-install flashboard dashboard check edited-dashboard.json
npx --no-install flashboard dashboard update DASHBOARD_ID edited-dashboard.json --if-revision OBSERVED_UPDATED_AT
```

Retain the observed updatedAt exactly, including its timestamp precision. The update input is the authored definition: omit server fields id, createdAt and updatedAt. On conflict, fetch the current version, reconcile your intended edit and preflight again; do not silently overwrite another editor. Updates invalidate old embed sessions. The authenticated host must obtain a new session.

For source schema changes, run `datasets check DATASET_ID`, inspect missing relations/columns and repair definitions with `datasets update DATASET_ID file.json --if-version OBSERVED_VERSION`. Recheck dependent queries and dashboards. A successful catalog check does not prove join uniqueness or correct business totals.

## Export, revoke and remove

```sh
npx --no-install flashboard chart query DASHBOARD_ID CHART_ID
npx --no-install flashboard chart page DASHBOARD_ID CHART_ID 1
npx --no-install flashboard chart export DASHBOARD_ID CHART_ID new-export.csv
npx --no-install flashboard dashboard revoke-embeds DASHBOARD_ID
```

For scoped checks use FLASHBOARD_TOKEN and FLASHBOARD_ORIGIN from a backend-minted session instead of admin authority; keep bearer URLs/tokens out of logs. Page indices start at zero and paging requires an ordered table chart. CSV export creates a new file, never overwrites one; it exports the bounded result/current page, with spreadsheet formula protection. Inspect truncation metadata. A hidden chart series is still present in details/CSV.

Revocation invalidates all existing sessions for that dashboard, not just one person. Disable a removed user's host-side authorization too, or the host may mint a new allowed session. To remove resources, inspect references and delete dashboards before datasets and then unused connections. Deletion does not remove source database tables.

## Handoff checklist

- Install the packaged CLI in a clean project and verify service health.
- Discover the actual source; verify a bounded query and known totals.
- Save valid dashboard JSON and record its IDs/revision without secrets.
- Open the real iframe at desktop and narrow widths; filter, clear and inspect data.
- Verify CSV scope/truncation and ordered table paging if used.
- Test two user/tenant policies through the authenticated host and reject an unauthorized Origin.
- Log out or deny permission after data is visible: clear the iframe, reject new sessions, then verify explicit recovery after access is restored.
- Renew a session while filters are active; verify revocation and authorized recovery.
- Back up metadata and its encryption key separately; document upgrade/rollback ownership.

Record any unperformed check. Use scoped credentials and run a single metadata writer. Review [deployment requirements](PRODUCT_READINESS.md). Use [troubleshooting](TROUBLESHOOTING.md) for failures rather than weakening permissions to make a demo pass.
