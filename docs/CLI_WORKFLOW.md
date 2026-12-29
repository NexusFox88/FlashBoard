# CLI authoring and maintenance

Claude Code and Codex can use the FlashBoard CLI directly. This path works without an installed Skill. To try five sample orders before connecting your database, [run the local tutorial](FIRST_DASHBOARD.md).

## Choose the working directory

Run `add` at the app root that contains the target `package.json`. In a monorepo this may be `apps/web`. Inspect the proposed paths before applying. If another developer edits one of those files, repeat the preview and read the new diff. Keep a separate commit for later customizations so you can distinguish those edits when removing the integration.

## Add analytics to an existing app

Use the same CLI build for preview, installation and removal. The chart example uses the published 0.8.1 npm package. The four [business dashboards](#start-with-a-business-dashboard) use a separate CLI archive.

### Preview a chart

Start inside a trusted Next.js App Router or Vite React project. Use Node.js 22.20+ and npm. Install your own app's dependencies before building it. This shell function keeps the example short.

```sh
flashboard_app() {
  npx --yes @flash_board/cli@0.8.1 "$@"
}
flashboard_app add chart --demo --json
```

The CLI prints file digests, conflicts, server settings, dependencies, a removal list and an `approval` digest. It does not edit the app, install app dependencies or start a service. The initial npx download uses the npm cache. Stop here to cancel. Run the same preview with `--diff` to read the proposed source, or use `add --interactive --demo` to select a target.

| Target          | What opens                                                           |
| --------------- | -------------------------------------------------------------------- |
| `chart`         | A React revenue chart backed by the saved countries query            |
| `dashboard`     | A signed, interactive iframe with country filtering                  |
| `analytics-api` | An authenticated POST endpoint and a page that shows its JSON result |

For a workspace choose the application with `--dir apps/portal` on every command. If two App Router trees exist, resolve the ambiguity before applying. Automatic installation requires a single npm lock. For pnpm, Yarn, Bun or mixed locks use `--diff` for manual integration and your existing package manager. An ordinary HTML site can [embed an iframe](EMBEDDING.md) with a separate server-side session endpoint.

### Install and check

Review the files and ensure `conflicts` is empty. The following example uses the first command's digest in place of `PASTE_REVIEWED_DIGEST`. Add the same flags you previewed. Start Docker with Compose and make sure port 3000 is free. Use `--port 4100` on both commands if necessary.

```sh
flashboard_app add chart --demo --apply PASTE_REVIEWED_DIGEST
node --test flashboard/access.test.mjs
npm run build
# Vite only, after the normal build
# node flashboard/build.mjs
flashboard_app run-app
```

A root Next.js app gets these additions. With `src/app`, the two routes move under `src`. The CLI installs the client in the new folder with scripts disabled. Your root package manifest and lock stay untouched.

```diff
+ app/analytics/page.jsx
+ app/api/flashboard/route.js
+ flashboard/Analytics.jsx
+ flashboard/handler.mjs
+ flashboard/identity.mjs
+ flashboard/definition.json
+ flashboard/access.test.mjs
```

Open `/analytics` on Next.js or `/analytics.html` on Vite at the printed loopback address. Vite gets a separate local backend. The sample uses five SQLite orders and a connection-scoped issuer valid for one day. The local account buttons simulate login. Before login expect HTTP 401. Choose Ada for $4,000, filter to the United States for $2,600, then switch to Ben for $9,000. Sign out. An old cookie must fail with 401.

### Start with a business dashboard

The [integration CLI archive](https://nexusfox88.github.io/FlashBoard/flashboard-add.tgz) adds four dashboard presets. The published 0.8.1 npm CLI only accepts the three targets above. Download the archive once to keep the same build throughout this example. Run the commands from your app root in the same terminal.

```sh
KIT=$(mktemp -d)
BASE=https://nexusfox88.github.io/FlashBoard
curl -fsSL "$BASE/flashboard-add.tgz" -o "$KIT/flashboard-add.tgz"
curl -fsSL "$BASE/flashboard-add.tgz.sha256" -o "$KIT/flashboard-add.tgz.sha256"
(cd "$KIT" && shasum -a 256 -c flashboard-add.tgz.sha256)
```

Continue only if the checksum matches. Install the tool outside your project. Start Docker and keep port 3000 free for the local demo.

```sh
npm install --prefix "$KIT" --ignore-scripts --no-audit --no-fund "$KIT/flashboard-add.tgz"
CLI="$KIT/node_modules/.bin/flashboard"
"$CLI" add ai-usage --demo --diff
```

Review the diff. Check that `conflicts` is empty. Use the exact `approval` digest and keep the same target and demo flags. When automating, pass the returned `confirm` array as separate arguments to the same executable after approval. Never evaluate a generated shell command.

**Choose by measure.** A workspace API report counts requests by project with `tenant-dashboard`. An AI report sums output tokens by model with `ai-usage`. Review the [preset contracts](https://nexusfox88.github.io/FlashBoard/agent/compatibility.json) before installing. In the integration CLI preview, inspect `contract.sum`, `contract.groupBy`, `contract.units` and `contract.sessionFilter`. If the measure does not match your existing data, stop and choose a different preset or define your own chart.

```sh
"$CLI" add ai-usage --demo --apply PASTE_REVIEWED_DIGEST
node --test flashboard/access.test.mjs
npm run build
# Vite only: node flashboard/build.mjs
"$CLI" run-app
```

Open the printed route and choose Ada, then Ben. Each preset provides an isolated sample dataset, one signed dashboard, daily totals, a breakdown, and a detail table. Pick **one** target per app. Stop your host and preview `"$CLI" undo` before installing another. After reviewing the removal list, run `"$CLI" undo --apply PASTE_REMOVAL_DIGEST`.

| Target               | Measure and grouping              |    Ada | Ada with filter |    Ben |
| -------------------- | --------------------------------- | -----: | --------------- | -----: |
| `ai-usage`           | Output tokens by model            | 42,000 | Atlas · 28,000  | 90,000 |
| `customer-analytics` | Events by feature                 |     54 | Reports · 42    |    100 |
| `revenue`            | Net USD by plan including refunds |  3,500 | Pro · 500       |  7,000 |
| `tenant-dashboard`   | Requests by project               |  2,500 | Editor · 1,250  |  4,000 |

Omit `--demo` on both commands for an existing service. The preset adds a host page with a signed iframe. Register the fields listed in the generated `flashboard/README.md` and bind each `activity` dataset reference in `flashboard/definition.json` to the returned ID before creating the dashboard. Supply the dashboard ID and membership checks below. The AI preset measures output tokens only. It does not calculate a customer invoice.

### Connect the application login

For a real integration, omit `--demo` from both the preview and apply commands in a clean project. Leave `FLASHBOARD_SAMPLE` unset. The handler denies issuance until you implement `flashboard/identity.mjs`. Replace the lookup functions below with your server's verified session and database calls.

```js
export async function identity(request) {
  const login = await readVerifiedSession(request);
  if (!login) return null;
  const member = await findCurrentMembership(login.userId, login.activeTeam);
  return {
    tenantId: member?.canReadRevenue ? member.tenantId : null,
    accessKey: login.analyticsRevocationKey,
  };
}
```

Use an opaque per-login revocation key. Revoke issued sessions with that key on logout or permission changes. Recheck membership for each request. Never accept tenant IDs, dashboard IDs or row filters from browser input. A verified login without membership gets 403. See [issuing and revoking sessions](EMBEDDING.md).

Set `APP_ORIGIN`, `FLASHBOARD_URL`, `FLASHBOARD_DASHBOARD_ID` and `FLASHBOARD_ISSUER` only on your server. Give the issuer `embeds:write` on the required connection. Use a registered dashboard matching the template's `tenant_id` policy and configured filter (`country` for the orders example). Adapt the sample definition and chart IDs to your model before deploying. No remote assets are created in this mode. Next.js mounts the handler automatically. With Vite, mount the exported Web Request handler at `POST /api/flashboard` on your own backend. Never deploy the local account switcher. Install the nested dependency on build hosts with `npm install --prefix flashboard --workspaces=false --ignore-scripts --no-package-lock`.

### Cancel or undo

A preview needs no cleanup. If you applied it, stop the app and run these commands from the same checkout and OS account. Copy the **new** digest from the removal preview.

```sh
flashboard_app undo
flashboard_app undo --apply PASTE_REMOVAL_DIGEST
```

Undo compares the original file hashes. It removes only unchanged generated files, unchanged isolated dependencies and the dedicated sample service and volume. Review `conflicts` for edited files that remain. Rebuild the host to refresh any old build output. The receipt is private to this machine under `~/.flashboard/add`. Keep the project path stable until cleanup. If Docker is offline, restore it and repeat the removal preview. If the plan is stale, preview again. Never overwrite an existing route or replace a symbolic link to force installation.

[Watch the Next.js walkthrough](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/#existing-app)

## Install in your app

With Node.js 22.20+ in your application directory, install the CLI and confirm the version.

```sh
npm install @flash_board/cli@0.8.1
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
