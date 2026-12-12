# CLI

Use the CLI to inspect data, save dashboards and test embedding from a terminal or coding agent. Commands return JSON, so an agent can use resource IDs and error codes directly.

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.1.3
npx --no-install flashboard help
```

The commands below use `flashboard` as shorthand for `npx --no-install flashboard`. Run them from the application project where the package is installed.

## Configuration

| Variable                       | Purpose                                                                 |
| ------------------------------ | ----------------------------------------------------------------------- |
| `FLASHBOARD_URL`               | Service address. Defaults to `http://localhost:4170`.                   |
| `FLASHBOARD_ADMIN_TOKEN`       | Backend administration credential for authoring.                        |
| `FLASHBOARD_CONNECTION_STRING` | Read-only source URI used by `connect`.                                 |
| `FLASHBOARD_TIMEOUT_MS`        | Optional request deadline, 1–300000 milliseconds.                       |
| `FLASHBOARD_TOKEN`             | Scoped token for testing an embedded view. Overrides admin credentials. |
| `FLASHBOARD_ORIGIN`            | Exact renderer origin required when using a scoped token.               |

The CLI reads process environment variables, not dotenv files. The [Skill runner](../../skills/flashboard/SKILL.md) loads private project configuration for you. Unset `FLASHBOARD_TOKEN` before returning to admin commands. Never put credential values in command arguments.

## Discover and connect

| Command                               | Result                                                              |
| ------------------------------------- | ------------------------------------------------------------------- |
| `doctor`                              | Diagnose service readiness and the configured runtime.              |
| `connectors`                          | List the running service's connector IDs, schemes and capabilities. |
| `connections list`                    | Find saved connections and their IDs.                               |
| `connect Reporting`                   | Register and test a source using `FLASHBOARD_CONNECTION_STRING`.    |
| `connections test CONNECTION_ID`      | Retest a saved connection.                                          |
| `connections connector CONNECTION_ID` | Inspect the adapter used by that connection.                        |
| `catalog CONNECTION_ID`               | List accessible tables and columns.                                 |

If `connect` returns `CONNECTION_SETUP_INCOMPLETE`, the connection already exists. Use `details.connectionId` and `details.resume` from the error to continue; do not register it again.

## Author and validate

Pass one JSON file, or `-` to read one JSON document from stdin. Inspect `schema query`, `schema dataset`, `schema dashboard` or `schema embed` for the current input format.

```sh
flashboard datasets create dataset.json
flashboard datasets check DATASET_ID
flashboard query validate query.json
flashboard query query.json
flashboard dashboard check dashboard.json
flashboard dashboard create dashboard.json
```

`query validate` and `dashboard check` check the definition against service metadata without querying the database. `query` executes it. `dashboard validate` is an offline structural check and cannot verify saved datasets. A successful validation is not proof that the numbers are correct.

## Update a dashboard

```sh
flashboard dashboard get DASHBOARD_ID
flashboard dashboard check dashboard.json
flashboard dashboard update DASHBOARD_ID dashboard.json --if-revision OBSERVED_UPDATED_AT
```

Use the exact `updatedAt` returned by `get`. The update file contains the dashboard definition, without `id`, `createdAt` or `updatedAt`. On `REVISION_CONFLICT`, load the latest version and reconcile the edit. Saving an update invalidates old embed sessions; obtain a fresh session to verify it.

## Embed and export

| Command                                         | Purpose                                                                                                  |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `init analytics-host`                           | Generate a new iframe host and authenticated-backend integration examples. Refuses existing directories. |
| `embed DASHBOARD_ID policy.json`                | Issue a scoped session. Output contains a bearer token and URL; keep it private.                         |
| `chart query DASHBOARD_ID CHART_ID`             | Query a saved chart.                                                                                     |
| `chart page DASHBOARD_ID CHART_ID 1`            | Fetch page 1 (the second page) of an ordered table chart.                                                |
| `chart export DASHBOARD_ID CHART_ID report.csv` | Write bounded chart data to a new CSV file. Refuses overwrite.                                           |
| `dashboard revoke-embeds DASHBOARD_ID`          | Invalidate all existing sessions for this dashboard.                                                     |

Chart query, page and export also accept an optional filter JSON file or stdin. Inspect `truncated` before treating an export as complete. For a working host integration, follow [Build and embed](../USER_GUIDE.md).

## Errors and retries

Success produces one JSON value on stdout. Failure produces an error on stderr and exits with code 1:

```json
{ "error": { "code": "REVISION_CONFLICT", "message": "…" } }
```

Optional `details` can identify invalid fields or a resumable operation. Use the code and details rather than matching message text. After a request timeout, inspect saved state before retrying a write; it may have completed.

For all commands, including resource updates and deletion, run `flashboard help`. For a worked sequence, see the [CLI workflow](../CLI_WORKFLOW.md).

## Create a complete local preview

```sh
flashboard demo analytics-demo
```

Requires Node 22.20+ and running Docker Compose. Generates isolated service/host directories, private credentials, a read-only synthetic SQLite source, an Acme-scoped dashboard and agent configuration. Prints the host URL and start command. Existing directories are rejected; failed setup retains files for diagnosis and attempts to stop its containers. `FLASHBOARD_DEMO_IMAGE` optionally selects a trusted native-compatible image for controlled testing; ordinary users should use the default published image.

## Generate an OIDC application

```sh
flashboard init-oidc analytics-app
```

Generates the complete login host and a provider setup guide. Configure your provider and private tenant grants, install dependencies, then start the application. This is separate from `init`, which creates a fixed-policy local preview without login.

## Date selections in chart requests (development source)

For a service whose live `chartQuery` schema contains `dateFilters`, the optional chart input file may contain `{ "dateFilters": { "reporting": { "kind": "absolute", "start": "2026-03-01", "end": "2026-04-01" } } }`. Use the same file with `chart query`, `chart page` or `chart export`. The full object also accepts `filters`, `parameters` and `page`; the explicit `chart page` argument takes precedence. Existing filter-array files remain valid. A null control value clears that optional selection; omitted keys use saved defaults. This extension is not in public 0.1.3. See [date controls](../DATE_CONTROLS.md) for a complete dashboard and scoped export example.

## Explore a saved chart (development source)

Pass an options file containing `{"drill":{"values":["US"],"details":true},"page":0}` to `flashboard chart query DASHBOARD_ID CHART_ID selection.json` or `flashboard chart export DASHBOARD_ID CHART_ID new-file.csv selection.json`. The chart must declare that path and its detail columns. See [drill tutorial](../DRILLDOWN.md); public 0.1.3 does not support it.

## Explain a chart result (development source)

Add `"explain": true` to the chart-query options file. A chart whose author enabled `showExplanation` returns permitted definitions, sources, selection and execution metadata alongside its rows. Other charts omit it. See [explanation tutorial](../EXPLAINING_RESULTS.md); this extension is not in public 0.1.3.

## MCP transport (development)

`flashboard mcp` exposes the existing service operations through stdio tools. It reserves stdin/stdout for MCP instead of the usual one-command JSON output. Set `FLASHBOARD_MCP_OUTPUT_DIR` to an existing private directory for session/CSV files and host templates. No new HTTP listener or model runtime is introduced. See [MCP setup and workflow](../MCP.md); this command is not in public 0.1.3.

## Verify grain at execution time (development)

`views check VIEW_ID [context.json]` is an observation of current data; inspect `status` and `consistency`. To enforce grain during subsequent semantic queries, set `grain.enforce: true` in the saved view definition and update it using its observed asset version. Native PostgreSQL/DuckDB/SQLite expose `semanticGrainGuard` in connector capabilities. `SEMANTIC_GRAIN_VIOLATION` means the model/source must be repaired, not that the CLI should retry without enforcement. See [grain enforcement](../SEMANTIC_VIEWS.md#reject-incorrect-grain-during-execution).

Related semantic dimensions are part of the development query JSON: `semantic.relatedDimensions: [{relationshipId, field, as}]`. Use the existing `query validate`, `query`, `dashboard validate/create` and `chart query/export` commands. Inspect `connectors` for `semanticLookups` and read the [lookup tutorial](../SEMANTIC_VIEWS.md#group-an-existing-metric-by-a-related-dimension) before composing sources. Public 0.1.3 does not include this extension.

## Asset history (development source)

Use `history list KIND ID`, `history get KIND ID VERSION` and `history diff KIND ID FROM TO`. `history restore KIND ID VERSION options.json` requires the observed `expectedVersion` in the options file; SQL can also require fresh `validation` context. `KIND` is `dataset`, `semanticView` or `dashboard`. SDK methods are `listAssetHistory`, `getAssetSnapshot`, `diffAssetVersions` and `restoreAssetVersion`. History is author-only and bounded. See the [worked restore procedure](../ASSET_HISTORY.md) for endpoints, permissions and recovery limitations. These operations are not in public 0.1.3.

## Publish a coordinated change (development)

Use drafts to edit a dependency component without changing live definitions. Check and preview it, publish atomically, then renew host sessions; a release can be rolled back as a complete component when its versions still match. See [the full release workflow](../RELEASE_WORKFLOW.md) for CLI/SDK/MCP and HTTP operations, separate draft/publisher scopes, fresh SQL validation context, conflicts and retention. These APIs are not in public 0.1.3.

## Inspect query runs (development source)

`runs list`, `runs get REQUEST_ID` and `runs cancel REQUEST_ID` inspect/cancel runs owned by the configured service credential. The administrator can inspect all runs. Match `execution.requestId` in query results or `error.requestId` in failures. See [runtime diagnostics and quotas](../QUERY_RUNTIME.md) for status transitions, rate limits and cancellation boundaries. Public 0.1.3 does not include these commands.

### Revoke one embed login (development build)

`flashboard dashboard revoke-session <dashboard-id> <target-file|->` accepts exactly `{ "sessionId": "<uuid>" }` or `{ "accessKey": "<trusted-login-key>" }`. It revokes existing sessions, not future issuance, and returns the count revoked. Use backend credentials with `embeds:write`; never use a viewer token. [Lifecycle example](../EMBEDDING.md#end-access-immediately-development-build). Public 0.1.3 does not include this command.

### Diagnose SQL and protect edits (development build)

`flashboard query diagnose query.json` returns the author report; branch on `outcome`, then use `runs get REQUEST_ID` for lifecycle status. See [diagnosis](../QUERY_RUNTIME.md#diagnose-an-author-query). Dataset/view/dashboard update commands now require an observed version condition; `dashboard update ID file --if-revision OBSERVED_UPDATED_AT` remains supported. Capture the baseline before editing, never immediately before submitting an old definition.
