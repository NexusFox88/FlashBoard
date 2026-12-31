# CLI

In 0.8.1 the generated `embed-events.mjs` supports [order actions and private views](../EMBEDDING.md#open-an-order-from-a-dashboard-row). Use a new output directory when refreshing a host. Preserve existing routes, authentication and private settings.

Use the CLI to inspect data, save dashboards and test embedding from a terminal or coding agent. Commands return JSON, so an agent can use resource IDs and error codes directly.

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.8.2
npx --no-install flashboard help
```

The commands below use `flashboard` as shorthand for `npx --no-install flashboard`. Run them from the application project where the package is installed.

## Choose the operation

Run `flashboard` from an installed CLI or use `npx --yes @flash_board/cli@0.8.2` in its place. The examples below use positional IDs. Replace each placeholder with the value from the previous response.

| I need to             | Read or validate first                                                                  | Write only after review                                                                     |
| --------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Add a chart to an app | `flashboard add chart --demo --json`                                                    | [Apply the reviewed file changes](../CLI_WORKFLOW.md)                                       |
| Find a source table   | `flashboard catalog CONNECTION_ID`                                                      | `flashboard datasets create dataset.json`                                                   |
| Inspect a result      | `flashboard query validate query.json` checks the request                               | `flashboard query query.json` reads source data without saving a chart                      |
| Change a saved chart  | `flashboard dashboard get DASHBOARD_ID` and `flashboard dashboard check dashboard.json` | `flashboard dashboard update DASHBOARD_ID dashboard.json --if-revision OBSERVED_UPDATED_AT` |

If the process loses its connection during a write, read the saved state before retrying. A missing client response does not tell you whether a create succeeded.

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

## Optional usage reporting

Starting with the npm CLI 0.8.2 and SDK installer 0.7.0, the first interactive authoring command explains what leaves your machine **before the first event**. Press **Enter** or **y** to accept the default (on), **n** to keep reporting off, or **s** to skip this run and decide next time. An unrecognized reply also skips. To decline before you start, run `flashboard telemetry disable`.

MCP, pipes, redirected output, stdin documents and SDK `--json` commands never prompt or enroll you. They can report after an interactive acceptance or an explicit `telemetry enable`. Installing a package, reading help and managing preferences send no events.

```sh
flashboard telemetry status
flashboard telemetry preview
```

These commands run offline. Preview shows a sample with a placeholder ID and the operation list. The same commands work under `flashboard-sdk telemetry`. The CLI, local MCP tools and SDK installer share the preference for your OS account. Coding agents should leave it unchanged unless you explicitly ask.

| Command                                   | Local effect                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `telemetry enable`                        | Save a random installation ID. Repeating this keeps the ID.                                                                    |
| `telemetry enable https://example.org/v1` | Choose your own compatible relay on first enable. Disable first to switch destinations. Plain HTTP is restricted to 127.0.0.1. |
| `telemetry reset`                         | Replace an existing ID. Does nothing while disabled.                                                                           |
| `telemetry disable`                       | Remember refusal and delete the ID. Does not erase past events or recall a request already sent.                               |

The private file is `~/.flashboard-telemetry/v1.json`. Set `FLASHBOARD_TELEMETRY=0`, `DO_NOT_TRACK=1`, `DNT=1` or `SEC_GPC=1` to pause reporting. Recognized CI environments also suppress it. No environment variable opts you in. In `status`, `choice` distinguishes pending, disabled and enabled. `enabled` describes the saved choice, `active` applies process restrictions and `blockedBy` names a restriction. None tests connectivity.

An event contains the random ID, authoring surface, allowed operation, outcome, package version, OS family and CPU family. Retries reuse a random event UUID. For example, an SDK automatic binding attempt can report `plan_auto` and `no_match`. A repeated installation reports `unchanged`. Nothing includes command arguments, paths, names, SQL, row values, prompts, errors, credentials or viewer identity. The embedded browser, server SDK, query service and generated project send no product usage events.

The standard Cloudflare relay sees the network address at ingress. It reconstructs events for PostHog US without forwarding the source address or request headers. It disables GeoIP and person profile processing. A custom relay has its own data policy. Delivery is best effort and never retries a business operation. An installation ID can link multiple commands across projects. It does not establish how many developers or customers use a dashboard.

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

### Compare from a host toolbar

Run `flashboard demo-controls comparison-demo`, then `cd comparison-demo/host && npm start`. Open the printed URL to compare US revenue with independent SQLite totals. The command returns `url`, `start` and `expected`. The [tutorial](../FIRST_DASHBOARD.md#compare-from-the-host-toolbar) covers the controls and role switch. A failed compatibility check stops setup. Use matching 0.8.1 packages and image.

## Generate an OIDC application

```sh
flashboard init-oidc analytics-app
```

Generates the complete login host and a provider setup guide. Configure your provider and private tenant grants, install dependencies, then start the application. This is separate from `init`, which creates a fixed-policy local preview without login.

## Date selections in chart requests

For a service whose live `chartQuery` schema contains `dateFilters`, the optional chart input file may contain `{ "dateFilters": { "reporting": { "kind": "absolute", "start": "2026-03-01", "end": "2026-04-01" } } }`. Use the same file with `chart query`, `chart page` or `chart export`. The full object also accepts `filters`, `parameters` and `page`; the explicit `chart page` argument takes precedence. Existing filter-array files remain valid. A null control value clears that optional selection; omitted keys use saved defaults. See [date controls](../DATE_CONTROLS.md) for a complete dashboard and scoped export example.

## Explore a saved chart

Pass an options file containing `{"drill":{"values":["US"],"details":true},"page":0}` to `flashboard chart query DASHBOARD_ID CHART_ID selection.json` or `flashboard chart export DASHBOARD_ID CHART_ID new-file.csv selection.json`. The chart must declare that path and its detail columns.

## Explain a chart result

Add `"explain": true` to the chart-query options file. A chart whose author enabled `showExplanation` returns permitted definitions, sources, selection and execution metadata alongside its rows. Other charts omit it.

## MCP transport

`flashboard mcp` exposes the existing service operations through stdio tools. It reserves stdin/stdout for MCP instead of the usual one-command JSON output. Set `FLASHBOARD_MCP_OUTPUT_DIR` to an existing private directory for session/CSV files and host templates. No new HTTP listener or model runtime is introduced.

## Verify grain at execution time

`views check VIEW_ID [context.json]` is an observation of current data; inspect `status` and `consistency`. To enforce grain during subsequent semantic queries, set `grain.enforce: true` in the saved view definition and update it using its observed asset version. Native PostgreSQL/DuckDB/SQLite expose `semanticGrainGuard` in connector capabilities. `SEMANTIC_GRAIN_VIOLATION` means the model/source must be repaired, not that the CLI should retry without enforcement. See [grain enforcement](../SEMANTIC_VIEWS.md#reject-incorrect-grain-during-execution).

Related semantic dimensions are part of the query JSON: `semantic.relatedDimensions: [{relationshipId, field, as}]`. Use the existing `query validate`, `query`, `dashboard validate/create` and `chart query/export` commands. Inspect `connectors` for `semanticLookups` and read the [lookup tutorial](../SEMANTIC_VIEWS.md#group-an-existing-metric-by-a-related-dimension) before composing sources.

## Asset history

Use `history list KIND ID`, `history get KIND ID VERSION` and `history diff KIND ID FROM TO`. `history restore KIND ID VERSION options.json` requires the observed `expectedVersion` in the options file; SQL can also require fresh `validation` context. `KIND` is `dataset`, `semanticView` or `dashboard`. SDK methods are `listAssetHistory`, `getAssetSnapshot`, `diffAssetVersions` and `restoreAssetVersion`. History is author-only and bounded. See the [worked restore procedure](../ASSET_HISTORY.md) for endpoints, permissions and recovery limitations.

## Review analytics in Git

Use this when you want to see which embedded dashboards would change before editing a live metric. Check `flashboard help` for `pull`, `validate` and `plan`. Use npm CLI 0.8.2 with service 0.8.1.

Start in your application repository. Set the service URL and a backend credential with read access to the intended connections, definitions and version history in your shell. Choose a restricted development environment. The pull includes **all visible definitions**, including SQL and fixed filter literals. Review them for confidential data before committing anything. Keep credentials, customer values and runtime policies outside Git.

```sh
flashboard pull dev
flashboard validate
flashboard plan dev
```

1. `pull dev` creates `analytics/` with one JSON file per dataset, semantic view and dashboard. SQL lives in separate matching files. For example, the revenue metric for a view named Orders lives in `semanticView.orders.json`. The map in `map.dev.json` holds server IDs and asset versions. The name `dev` labels the mapping. It does not select a URL or credentials.
2. `validate` runs offline. It checks schemas, references, dependencies and drill fields. `databaseChecked: false` means the database has not run the SQL. Keep a separate test with real source data.
3. Edit the metric definition, run `validate` again, then run `plan dev`. With two dashboards named One and Two using Orders, a change in the view produces the following impact report.

```json
{
  "environment": "dev",
  "added": [],
  "modified": ["semanticView.orders"],
  "affected": ["dashboard.one", "dashboard.two"],
  "proposedDeletes": [],
  "readOnly": true,
  "databaseChecked": false
}
```

Impact is conservative at the resource level. Review every dependent dashboard even if it uses a different metric from the same view. A missing unreferenced definition appears in `proposedDeletes`. A broken reference stops validation. Planning uses read calls only and never creates drafts, publishes or deletes resources.

To compare an equivalent environment with different IDs, switch the URL and credential and run `flashboard pull test` **before editing**. The normalized definitions must match, and the resource names must be unique within their kind. Both maps can then use the same definitions. For renamed assets, different definitions or `LOCAL_CHANGES`, pull into an empty sibling directory with `flashboard pull dev analytics-review` and review the diff. The CLI never overwrites an existing file. All three commands accept a directory as their final argument.

If you see `ENVIRONMENT_MISMATCH` or `REMOTE_CHANGED`, check the target and reconcile a fresh pull. Never copy one environment's IDs to another. Review the draft and test its embed separately before publishing.

### Preview, apply and recover a Git revision

With 0.8.1, [configure the test tenant and separate publisher](../RELEASE_WORKFLOW.md#preview-and-promote-a-git-change). The developer runs `flashboard preview test dashboard.one review.json PRIVATE_SESSION_FILE`. Review the changes and the private iframe. The protected publisher uses `flashboard apply test review.json APPROVED_SHA256` or `flashboard rollback test review.json APPROVED_SHA256`. The approved digest comes from the reviewed preview output. Never upload the session file.

### Run dashboard acceptance tests

In 0.8.1, create [the reviewed suite and private viewer context](../ANALYTICS_TESTS.md) before promotion. `flashboard test [directory]` reads `acceptance.json` from `analytics/` by default. Supply `FLASHBOARD_URL` and `FLASHBOARD_TEST_CONTEXT`. Read the JSON report on stdout. Exit 0 passes, 1 identifies failed assertions and 2 means the result could not be established. New project publications through `apply` require a passing suite for the reviewed draft.

In 0.8.1, `preview` includes `metricImpact` and `independentReviewRequired`. Use `flashboard drafts check DRAFT_ID OPTIONS_FILE` for the underlying diff. When a [protected service](../RELEASE_WORKFLOW.md#require-independent-verification-on-the-server) returns a binding, route it to the separate verifier. The author CLI cannot attest its own result.

For a nonzero test result, read `summary` first and use [the failure path](../ANALYTICS_TESTS.md#find-the-first-fix) to decide whether to correct the model or restore the viewer context. The MCP tool returns the same report under `structuredContent.result`.

Use `flashboard drafts project-preview DRAFT_ID OPTIONS_FILE NEW_SESSION_FILE` to renew the same preview. Include `expectedVersion`, the physical `dashboardId` and any required `validation`. The server controls the policy. The output file is private.

## Publish a coordinated change

Use drafts to edit a dependency component without changing live definitions. Check and preview it, publish atomically, then renew host sessions; a release can be rolled back as a complete component when its versions still match. See [the full release workflow](../RELEASE_WORKFLOW.md) for CLI/SDK/MCP and HTTP operations, separate draft/publisher scopes, fresh SQL validation context, conflicts and retention.

## Inspect query runs

`runs list`, `runs get REQUEST_ID` and `runs cancel REQUEST_ID` inspect/cancel runs owned by the configured service credential. The administrator can inspect all runs. Match `execution.requestId` in query results or `error.requestId` in failures. See [runtime diagnostics and quotas](../QUERY_RUNTIME.md) for status transitions, rate limits and cancellation boundaries.

### Revoke one embed login

`flashboard dashboard revoke-session <dashboard-id> <target-file|->` accepts exactly `{ "sessionId": "<uuid>" }` or `{ "accessKey": "<trusted-login-key>" }`. It revokes existing sessions, not future issuance, and returns the count revoked. Use backend credentials with `embeds:write`; never use a viewer token. [Lifecycle example](../EMBEDDING.md#end-access-immediately).

### Diagnose SQL and protect edits

`flashboard query diagnose query.json` returns the author report; branch on `outcome`, then use `runs get REQUEST_ID` for lifecycle status. See [diagnosis](../QUERY_RUNTIME.md#diagnose-an-author-query). Dataset/view/dashboard update commands now require an observed version condition; `dashboard update ID file --if-revision OBSERVED_UPDATED_AT` remains supported. Capture the baseline before editing, never immediately before submitting an old definition.

### Review an unpublished dashboard

**New in 0.2.2.** Run `flashboard schema draftEmbed`, then `flashboard drafts embed DRAFT_ID review.json NEW_FILE`. Use a new private file for each issuance. Only the file contains the token and URL. See [review options and iframe example](../RELEASE_WORKFLOW.md#review-the-draft-in-your-app).

For [comparison drill](../DRILLDOWN.md#compare-the-rows-behind-two-periods), send `{"drill":{"values":["US"],"details":true,"period":"previous"}}` to both chart query and export for an eligible market chart.
