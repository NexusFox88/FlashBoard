# Standard integration: your agent → data source → iframe

For installation without a source checkout or build, start with [the prebuilt package and container guide](REGISTRY_INSTALL.md), then continue with agent authoring below. The source-build alternatives follow.

For the independent extracted-connector deployment, use [the Compose overlay](DEPLOYMENT.md#independent-connector-compose). It packages the local connector source with either the base driver set or base plus Trino, while keeping the same CLI/agent/iframe workflow below. Plain Compose and the Node quick start retain the native adapters for compatibility.

Requires Node 22+, npm, and access to a supported data source. Run `flashboard connectors` against the running service to discover registered adapters. This walkthrough uses PostgreSQL with a SELECT-only role; DuckDB uses an existing file mounted on the server. See [connector coverage](CONNECTORS.md). No Codex login, model subscription, or database fixture is required by Flashboard itself. Your own Claude/Codex performs the authoring through the same JSON CLI/API.

## 1. Run a Flashboard instance

For the published preview, use [the public download instructions](RELEASING.md#download-the-public-preview) before running these commands. If you build a development revision instead, build its matching integration packages in step 2.

From the Flashboard source distribution:

```sh
npm ci
npm run build
npm run setup
npm start
```

`setup` generates independent secrets in `.env` (mode 0600); it refuses to overwrite existing configuration. Use `npm run setup -- --help` for usage without writes. Extra arguments are rejected; there is no --force or --dry-run option. Keep CONNECTION_KEY stable and back it up with the metadata: replacing it makes saved database credentials unreadable. `npm start` runs compiled server JavaScript and loads `.env` explicitly.

API, dashboard studio and iframe renderer are served together at **http://localhost:4170**. STATIC_DIR points at apps/playground/dist; no Vite process is needed. For deployment set PUBLIC_APP_URL to the public HTTPS origin and forward traffic to this one service. See [DEPLOYMENT.md](DEPLOYMENT.md) for configuration, persistence and operational limits. The backend must be able to reach the selected source; localhost and file paths refer to the backend machine.

Frontend development can still use `npm run dev` on 4173 with its API proxy to 4170. Set PUBLIC_APP_URL to the development renderer origin for sessions created in that mode. Existing .env files are not rewritten by setup: add STATIC_DIR and adjust PUBLIC_APP_URL manually when migrating from the previous two-process setup.

## 2. Install CLI in the user's project

The current public preview includes iframe dashboard/query notifications in its generated host and fixes same-token renewal. There is currently no published npm registry release. Download [the public preview](RELEASING.md#download-the-public-preview) when using its matching service revision. For development builds, use [a verified CI preview bundle](RELEASING.md#download-a-ci-preview-bundle) from the matching source commit, or build local release archives:

```sh
npm run pack:release
```

Copy the complete `release/` directory to the user's machine or supply it with a release. From that directory, run `node verify-release.mjs .` before installing; the included README explains the standalone steps. In a separate Node project, install the three archives together (substitute the directory containing your archives):

```sh
npm install /path/to/release/flash_board-schema-0.1.2.tgz /path/to/release/flash_board-client-0.1.2.tgz /path/to/release/flash_board-cli-0.1.2.tgz
npx --no-install flashboard help
npx --no-install flashboard init analytics-host
```

The new directory includes a dependency-free Node backend, iframe frontend, environment template, AGENTS.md instructions and an authoring/ directory with editable JSON examples. Existing directories are never overwritten. For React integration also install the React archive alongside the matching schema/client archives. A future registry release can simplify installation; do not assume `npx @flash_board/cli` is already published.

## 3. Give your coding agent the interface and credentials

Provide secrets through the agent's execution environment or secret manager. Do not put them into prompts or frontend `.env` variables. Set:

- FLASHBOARD_URL: API base URL.
- FLASHBOARD_ADMIN_TOKEN: the instance's ADMIN_TOKEN.
- FLASHBOARD_CONNECTION_STRING: your dedicated read-only database login URI.
- FLASHBOARD_TIMEOUT_MS (optional): per-request deadline in milliseconds, an integer from 1 to 300000; omission retains transport defaults.

The CLI rejects missing or surplus arguments before any side effects; inspect JSON stderr `error.details.usage` or run `flashboard help` to repair the invocation. There is no `--dry-run` option: use the documented validation/preflight commands before saving.

The CLI accepts legacy BASE_URL and ADMIN_TOKEN as fallbacks. It does not auto-load .env files. Use your tool's environment support or Node's `--env-file` when launching the installed CLI. Credentials in a generated host's .env are read only by that backend's `npm start` command.

Tell Claude/Codex:

> Read analytics-host/AGENTS.md. Use the installed Flashboard CLI to connect to the database configured in the environment. Inspect its actual catalog, register the reporting fields, query to verify results, then create and validate an interactive dashboard for [my analysis requirement]. Do not assume column names. Integrate it into [my project]. Derive row permissions from [my authenticated user/tenant policy]. Verify filtering, scoped access and iframe session refresh. Never expose credentials.

The agent can run these composable commands:

```sh
npx --no-install flashboard doctor
npx --no-install flashboard connect "Reporting database"
npx --no-install flashboard datasets create dataset.json
npx --no-install flashboard query query.json
npx --no-install flashboard dashboard validate dashboard.json
npx --no-install flashboard dashboard create dashboard.json
npx --no-install flashboard chart query DASHBOARD_ID CHART_ID filters.json
```

The generated AGENTS.md documents JSON shapes. All inputs are explicit: no preselected sales table, built-in tenant or machine-local credentials. Save IDs from JSON stdout. Errors use JSON stderr and a nonzero exit status. `connect` creates a connection then tests/discovers it. `CONNECTION_SETUP_INCOMPLETE` means it is already saved: use `details.connectionId`, inspect the failure stage/cause, repair its credentials with `connections update ID file` if needed, and run the argument arrays in `details.resume` (test, then catalog). Do not rerun connect and create duplicates. An error during the initial registration can leave its outcome unknown; inspect connections list before retrying, and do not assume names are unique.

## 4. Configure the iframe host or adapt your existing app

Copy analytics-host/.env.example to analytics-host/.env. Fill in API URL, admin token, saved dashboard ID, renderer origin, host origin/port and an explicit row policy. For example, only if the registered datasets have a tenant_id field:

```dotenv
FLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"your-tenant-id"}]
```

An explicit `[]` grants every row in the dashboard datasets. For a real multi-user app, derive restrictions in its authenticated backend; don't accept a browser-supplied tenant as authority. All charts must include the restricted fields in their registered datasets.

```sh
cd analytics-host
npm start
```

The host uses no npm dependencies and listens on loopback. Its backend POST /api/session signs a dashboard-scoped session; the frontend receives only the temporary URL. Renewal updates the existing iframe URL; the current renderer validates the new fragment token and preserves filters and expanded panels for the same dashboard. A full host-page reload also obtains a fresh session. No fixed dashboard IDs, tokens, localhost test secret files or sample data are needed by the template.

In an existing app, move the session handler behind that app's authentication and use the returned URL in its frontend. The generated authenticated-session.mjs provides a standard Request/Response handler: wire its authenticate callback to verified login, authorize to current application permissions, and issue to the private Flashboard client. The [adapter guide](../packages/cli/templates/README.md#integrate-an-existing-authenticated-backend) includes the concrete wiring example. Do not deploy the fixed-policy loopback server as your application authentication layer. For React, use `<iframe src={session.url} title="Analytics" />` with a stable component identity. The current renderer accepts refreshed token fragments and preserves filters for the same origin/dashboard path. A key derived from session.url would remount the iframe and reset state. If using EmbeddedDashboard directly, update its token prop. Older renderer builds require a full reload and do not support this preservation.

## 5. Acceptance checks

Compare initial chart values with expected database results; change and clear a filter; inspect returned data; verify a second tenant is excluded; refresh the session and reload the host. A scoped token cannot run arbitrary queries or administration. To exercise the saved chart through CLI with a scoped token, set FLASHBOARD_TOKEN and FLASHBOARD_ORIGIN, then run chart query. Embed output contains a bearer credential; keep it out of logs.

Origins refer to the document issuing API requests (the iframe renderer for iframe embeds), not the parent page. The generated host renews sessions automatically before expiry with bounded retries; the same iframe retains filters and expanded panels during token updates, with fresh access validation and queries. Configure parent framing through the Flashboard deployment's EMBED_PARENT_ORIGINS setting; application login and HA storage are not implemented by this local starter.

## Export a chart result

Run `npx --no-install flashboard chart export DASHBOARD_ID CHART_ID new-export.csv filters.json` (omit the filters file to use the saved chart filters only). The command prints JSON metadata and writes CSV to a new private file. Check truncated before treating the output as complete. To export as an embedded viewer, set FLASHBOARD_TOKEN and FLASHBOARD_ORIGIN; the same row restrictions apply. React-rendered charts also offer Download CSV for the currently displayed result. A limited-result label appears when the query is truncated.

Agent authoring can inspect live input formats with `flashboard schema query` / `flashboard schema dashboard`, check a query with `flashboard query validate query.json`, and check a dashboard with `flashboard dashboard check dashboard.json`. These checks use metadata without SQL execution or writes; follow with a bounded real query before saving the final dashboard.

For authoring files, conditional edits, data drift, exports and a complete acceptance checklist, continue with [the user guide](USER_GUIDE.md). For setup failures, origins, credentials and recovery, use [troubleshooting](TROUBLESHOOTING.md). Operators should keep the [deployment and maintenance guide](DEPLOYMENT.md) with their instance configuration.
