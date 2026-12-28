# API and SDK

Use the API to publish dashboard definitions from a trusted process and serve them to signed-in customers. Choose the caller first. A viewer can query an approved dashboard without ever receiving your database credentials.

## Embed API by task

| What the customer needs               | First call                                                                                                            | What the application keeps                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Open a dashboard in an iframe         | [Issue a session](../embed/create-embed-session.md) on the backend                                                    | A server-side revocation handle. The iframe receives the URL. |
| Render a saved chart in React         | [Query the saved chart](../embed/query-chart.md)                                                                      | The current viewer’s rows and filters                         |
| Choose metrics or grouping            | [Read the viewer catalog](../embed/analytics-catalog.md), then [query the view](../QUERY_ANALYTICS.md)                | Only fields granted to this session                           |
| Download the current selection        | [Grant CSV access](../embed/export-permissions.md)                                                                    | The same filters and tenant boundary used for display         |
| Leave and return to a filtered report | [Save a private bookmark](../embed/deep-links.md)                                                                     | A user-bound reference in your application                    |
| Stay on the page after expiry         | [Renew on the backend](../embed/renew-embed-session.md)                                                               | A new session after a fresh access check                      |
| Sign out or lose a role               | [Revoke one session](../embed/revoke-embed-session.md) or [close all affected logins](../embed/revoke-user-access.md) | An access decision that also prevents reissue                 |

**Try the HTTP contract.** [Run the same request with curl, Node.js and Python](../embed/viewer-http.md). Each client reads two authorized groups from PostgreSQL and verifies that the former viewer loses access. No application code or cloud account is required.

### Choose the credential

| Process                | Credential                                             | Boundary                                                                                                                                       |
| ---------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Author or coding agent | [Scoped service credential](../SERVICE_CREDENTIALS.md) | Grant only the approved connections and authoring operations.                                                                                  |
| Application backend    | Separate service credential with `embeds:write`        | Derive the [row policy](../embed/row-level-security.md) from current membership and choose the [renderer origin](../embed/allowed-origins.md). |
| Browser                | Short-lived viewer grant                               | Send the token as a bearer credential for a custom UI, or navigate the iframe to the signed URL.                                               |
| Operator               | Bootstrap administrator                                | Manage credentials and deployment settings outside the browser.                                                                                |

The endpoint tables below omit the `/api` prefix. When using the SDK, pass the service origin **without** that prefix. In an iframe, [listen for chart events](../embed/iframe-events.md) before treating a dashboard as loaded.

## Create a client

```sh
npm install --registry=https://registry.npmjs.org @flash_board/client@0.8.1
```

```ts
import { createClient } from "@flash_board/client";

// Backend code. These values come from your private configuration.
const client = createClient({
  baseUrl: process.env.FLASHBOARD_URL!,
  token: process.env.FLASHBOARD_TOKEN!,
  timeoutMs: 30_000,
});

const connections = await client.listConnections();
```

`baseUrl` is the service origin without `/api`. `token` accepts a string or a function returning the current token. `timeoutMs` is optional, from 1 to 300000 milliseconds. Requests are not automatically retried.

For HTTP, send `Authorization: Bearer TOKEN` and `Content-Type: application/json` when providing a body. Successful requests return the resource directly, without a `data` wrapper.

### Check an integration without making a change

Run `listConnections()` as the scoped author. Find the connection you expect, then ask for its catalog. Seeing a connection checks its visibility. Reading a table still depends on the database account. For a signed-in customer, start with the [viewer catalog](../embed/analytics-catalog.md) instead.

```ts
const source = connections.find(
  (entry) => entry.id === process.env.CONNECTION_ID,
);
if (!source) throw new Error("Check the author scope and connection ID");
const catalog = await client.catalog(source.id);
```

Keep catalog contents out of customer logs. A viewer only needs the fields its dashboard grants.

## Resources

| Resource      | What it represents                                                                |
| ------------- | --------------------------------------------------------------------------------- |
| Connection    | A saved database connection. Responses omit the source credential.                |
| Dataset       | An explicit set of reporting fields from a connection. Queries refer to its ID.   |
| Dashboard     | Saved charts, layout and interactive filter definitions.                          |
| Embed session | Short-lived read access to one dashboard, constrained by origins and row filters. |

An admin credential can author resources. An embed token can read its dashboard and query its saved charts; it cannot connect databases, author queries or edit definitions.

## Authoring endpoints

All paths below start with `/api`. Health is public. For protected resources use a service credential with the required operation and connection scope, or an administrator where the endpoint requires one.

| HTTP                             | Client method                | Purpose                                              |
| -------------------------------- | ---------------------------- | ---------------------------------------------------- |
| `GET /health`                    | `health()`                   | Service health.                                      |
| `GET /connectors`                | `listConnectors()`           | Installed drivers and capabilities.                  |
| `GET /connections`               | `listConnections()`          | Saved connections.                                   |
| `POST /connections`              | `createConnection(input)`    | Save `{name, connectionString}`.                     |
| `POST /connections/:id/test`     | `testConnection(id)`         | Test access.                                         |
| `GET /connections/:id/catalog`   | `catalog(id)`                | Discover tables and columns.                         |
| `GET /connections/:id/connector` | `getConnectionConnector(id)` | Inspect this connection's capabilities.              |
| `GET /datasets`                  | `listDatasets()`             | Saved datasets.                                      |
| `POST /datasets`                 | `createDataset(input)`       | Register reporting fields.                           |
| `POST /datasets/:id/check`       | `checkDataset(id)`           | Check source columns still exist and are accessible. |
| `POST /query/validate`           | `validateQuery(input)`       | Validate without database execution.                 |
| `POST /query`                    | `query(input)`               | Execute a structured query.                          |
| `GET /dashboards`                | `listDashboards()`           | Saved dashboards.                                    |
| `POST /dashboards/validate`      | `validateDashboard(input)`   | Validate a dashboard against registered datasets.    |
| `POST /dashboards`               | `createDashboard(input)`     | Save a dashboard definition.                         |

`PUT /connections/:id`, `/datasets/:id` and `/dashboards/:id` update resources; the client provides `updateConnection`, `updateDataset` and `updateDashboard`. Connection updates accept a partial input; dataset and dashboard updates take a full definition. The corresponding `DELETE` paths and `deleteConnection`, `deleteDataset`, `deleteDashboard` methods remove metadata, never source tables. Referenced resources cannot be deleted.

## Request schemas

Call `GET /api/schemas` for the names your running service exposes. Retrieve a contract with `GET /api/schemas/:name` or `client.getInputSchema(name)`. Check `requiresServerValidation` before assuming a local parse is sufficient.

| Operation             | Schema names                                                                   |
| --------------------- | ------------------------------------------------------------------------------ |
| Source setup          | `connection`, `connectionUpdate`, `dataset`                                    |
| Querying              | `query`, `queryExecution`, `chartQuery`                                        |
| Dashboards and access | `dashboard`, `embed`, `serviceCredential`                                      |
| Modeling              | `sqlValidate`, `sqlPreview`, `semanticView`, `semanticCheck`, `metricSearch`   |
| Change control        | `assetRestore`, `releaseDraft`, `releaseOptions`, `draftPreview`, `draftEmbed` |

`POST /api/query/validate` checks a structured query without executing it. A successful validation cannot prove database reachability, correct totals or viewer isolation. Execute a small query and compare one known group before publishing.

For example, a query against an existing dataset:

```json
{
  "datasetId": "YOUR_DATASET_ID",
  "dimensions": ["country"],
  "metrics": [{ "field": "revenue", "op": "sum", "as": "revenue" }],
  "orderBy": [{ "field": "revenue", "direction": "desc" }],
  "limit": 20
}
```

Replace the dataset ID and field names with values from your registered dataset. A query returns `columns`, `rows`, `rowCount` and `truncated`. Check `truncated` before interpreting the result as complete. JSON Schema describes the input shape; preflight and execution additionally check registered fields, connector support and source access.

## Embed sessions

Issue sessions on your authenticated backend after checking the user's access:

```ts
const session = await client.createEmbed(dashboardId, {
  permissions: {},
  expiresIn: 900,
  allowedOrigins: ["https://analytics.example.com"],
  rowFilters: [{ field: "tenant_id", op: "eq", value: verifiedTenantId }],
});
```

`dashboardId` is a saved dashboard; `verifiedTenantId` comes from your server-side identity. `allowedOrigins` contains the **renderer** origin. Configure allowed **parent application** origins separately through `EMBED_PARENT_ORIGINS`.

The result contains `token`, `expiresAt` and an iframe `url`. Return it only to the authorized application user; do not log it. Default expiry is 900 seconds, maximum 3600. Restrictions apply to every chart, and each restricted field must be exposed by every chart's dataset.

| HTTP                                         | Client method                                 | Authorization                  |
| -------------------------------------------- | --------------------------------------------- | ------------------------------ |
| `POST /dashboards/:id/embed`                 | `createEmbed(id, input)`                      | Admin or scoped `embeds:write` |
| `POST /dashboards/:id/read`                  | `getDashboard(id)`                            | Admin or matching embed token  |
| `POST /dashboards/:id/charts/:chartId/query` | `queryChart(id, chartId, filters?, options?)` | Admin or matching embed token  |
| `POST /dashboards/:id/embed/revoke`          | `revokeEmbeds(id)`                            | Admin                          |

Scoped requests require the exact renderer `Origin`. Browser clients send it automatically; a backend testing a scoped token must supply it explicitly. Viewer filters are combined with the saved chart query and signed row restrictions. They cannot broaden access.

`exportChart` uses the same chart-query endpoint and formats its bounded result as CSV in the client; there is no separate export endpoint. Use the [generated host](../../packages/cli/templates/README.md) for iframe renewal, logout handling and status notifications.

| Additional request                           | Body                                                 | Result                                                |
| -------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| `POST /dashboards/:id/analytics/catalog`     | `{}`                                                 | Allowed view, metrics, dimensions, filters and grains |
| `POST /dashboards/:id/analytics/query`       | `viewId`, `metrics` and optional grouping or filters | Authorized rows with a truncation flag                |
| `POST /dashboards/:id/embed/sessions/revoke` | Exactly one of `sessionId` or `accessKey`            | Count of sessions revoked                             |

The first two calls require an analytics grant. The last runs on your backend with issuer privileges. See [request and response examples](../embed/viewer-http.md#read-the-response).

## Updates and errors

### Handle a rejected request

Record the HTTP status, error code and `X-Request-Id`. Keep authorization headers, connection strings and complete iframe URLs out of logs. For a chart error, match the server request ID to [query diagnostics](../QUERY_RUNTIME.md).

| HTTP | Example                                            | Recovery                                                                                       |
| ---- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 400  | `INVALID_ANALYTICS_QUERY`                          | Compare the body with the allowed input shape. An empty metrics array is invalid.              |
| 401  | `UNAUTHORIZED`                                     | Check the bearer header. The host must recheck the login before issuing a replacement.         |
| 403  | `ORIGIN_DENIED`, `ANALYTICS_DENIED` or `FORBIDDEN` | Clear the old result. Check the origin, catalog and session status in that order.              |
| 404  | `NOT_FOUND`                                        | Check the deployment, dashboard and chart IDs.                                                 |
| 412  | `REVISION_CONFLICT`                                | Reload the current definition, compare and reapply the intended change.                        |
| 428  | `PRECONDITION_REQUIRED`                            | Read the version first and supply the observed `If-Match` value.                               |
| 429  | Request capacity reached                           | Respect `Retry-After` where present. Stop superseded reads and avoid replaying writes blindly. |

### Save a change without losing another edit

Suppose two editors read the same dashboard. The first saves it. The second sends the original ETag and receives 412. Show the new version and the pending edit together. Substituting the newest ETag without reviewing the diff would discard the first edit. [Walk through a concurrent update](../ASSET_AUDIT.md).

Updates require an observed version: `{expectedVersion}` for datasets, views and dashboards, or the observed dashboard `updatedAt` as `updateDashboard(id, definition, {expectedRevision})`. Missing conditions return 428; stale conditions return 412. HTTP clients send it as a quoted `If-Match` value. A successful edit invalidates prior embed sessions.

Failures return `{error: {code, message, details?}}`. The SDK throws `ApiError` with `status`, `code` and optional `details`.

| Code                | Next action                                                   |
| ------------------- | ------------------------------------------------------------- |
| `VALIDATION_ERROR`  | Correct the reported input paths.                             |
| `NOT_FOUND`         | Verify the resource ID and whether it was removed.            |
| `REVISION_CONFLICT` | Reload the dashboard and reconcile your update.               |
| `RESOURCE_IN_USE`   | Inspect dependent resources before deleting.                  |
| `UNSUPPORTED_QUERY` | Check the connection's declared capabilities.                 |
| `DATABASE_ERROR`    | Inspect safe diagnostic details and the source configuration. |
| `REQUEST_TIMEOUT`   | SDK deadline expired. Inspect state before retrying a write.  |

For implementation-level behavior, contributors can consult the repository's [implementation contract](../CONTRACT.md) and [client source](../../packages/client/src/index.ts).

## Mapped dimension selections

With `dashboard.filters[].targets`, `queryChart` and `exportChart` still accept ordinary Filter arrays, but field names are logical control keys. For example, `{field:"market",op:"eq",value:"US"}` may map to country in one chart and region in another. The backend resolves only declared targets; signed row filters remain actual dataset fields. Unknown control keys return INVALID_FILTER. A known control without a target contributes no restriction to that chart. See [the complete mapping example](../DIMENSION_FILTERS.md).

## Category drill

`queryChart(id, chartId, filters, {drill: {values: ["US"], details: true}, page: 0})` returns the saved detail columns for the selected path. `exportChart` accepts the same options. Declare fields on the saved chart; viewers provide only values. See [category drill and source rows](../DRILLDOWN.md) for a complete definition, semantic constraints and tenant-scoped verification.

## Explain a result

For a saved chart with `showExplanation: true`, call `queryChart(id, chartId, filters, {explain: true})`. The optional response `explanation` includes permitted metric dependencies, source versions, caller selections and execution metadata. It never elevates access to SQL, models or audit logs. See [result explanations](../EXPLAINING_RESULTS.md) for disclosure and unknown freshness semantics.

## Runtime grain checks

Set `grain.enforce: true` when creating or updating a semantic view to reject duplicate/NULL keys during semantic queries, chart queries, detail drill and CSV. No new query endpoint or viewer permission is added. Discover `capabilities.semanticGrainGuard` before enabling it; current native PostgreSQL/DuckDB/SQLite paths support it. `checkSemanticView` reports `consistency: "single-statement"` on those paths and `"separate-read-queries"` on fallback adapters. See [runtime grain enforcement](../SEMANTIC_VIEWS.md#reject-incorrect-grain-during-execution) for scope, failures and cost.

## Related semantic dimensions

Use `semantic.relatedDimensions: [{relationshipId, field, as}]` in the existing query or saved chart. Native PostgreSQL/DuckDB/SQLite advertise `semanticLookups`. Aliases work as dimensions, permitted filters and declared drill/detail fields; same-statement grain enforcement is mandatory. Target updates validate dependent dashboards and invalidate previous sessions. Opt-in explanations add `source.related` with selected names/versions/aliases. See the [related dimension tutorial](../SEMANTIC_VIEWS.md#group-an-existing-metric-by-a-related-dimension).

## Asset history

Use `history list KIND ID`, `history get KIND ID VERSION` and `history diff KIND ID FROM TO`. `history restore KIND ID VERSION options.json` requires the observed `expectedVersion` in the options file; SQL can also require fresh `validation` context. `KIND` is `dataset`, `semanticView` or `dashboard`. SDK methods are `listAssetHistory`, `getAssetSnapshot`, `diffAssetVersions` and `restoreAssetVersion`. History is author-only and bounded. See the [worked restore procedure](../ASSET_HISTORY.md) for endpoints, permissions and recovery limitations.

## Publish a coordinated change

Use drafts to edit a dependency component without changing live definitions. Check and preview it, publish atomically, then renew host sessions; a release can be rolled back as a complete component when its versions still match. See [the full release workflow](../RELEASE_WORKFLOW.md) for CLI/SDK/MCP and HTTP operations, separate draft/publisher scopes, fresh SQL validation context, conflicts and retention.

### Server-enforced review in 0.8.1

`POST /api/drafts/:id/check` returns `metricImpact` entries with `viewId`, `metricId`, `dashboardId` and `chartId`. A protected server also returns a six-field `binding`. A trusted verifier calls `POST /api/drafts/:id/review` with the original `expectedVersion`, optional `validation`, unchanged `binding`, boolean `passed` and UTC `expiresAt` up to 15 minutes ahead. Success returns `draftId`, `draftVersion`, `passed` and `expiresAt`. A recorded negative decision blocks publication.

The author cannot submit this decision. The publisher posts the ordinary release options to `/api/drafts/:id/publish`. The server checks the decision again inside the transaction. [Configure independent review and handle failures](../RELEASE_WORKFLOW.md#require-independent-verification-on-the-server).

## Runtime diagnostics

`GET /api/runs`, `GET /api/runs/:requestId`, and `POST /api/runs/:requestId/cancel` (body `{}`) require an administrator or `queries:execute` service credential. Services access only their own runs. Embedded callers use `/api/dashboards/:dashboardId/runs` with their token and allowed Origin, limited to that exact session. SDK: `listRuns(dashboardId?)`, `getRun(id, dashboardId?)`, `cancelRun(id, dashboardId?)`. Query results include `execution`; errors expose the `X-Request-Id` header through `ApiError.requestId`. `query(input, {signal})` and `queryChart(..., {signal})` support cancellation. See [runtime diagnostics](../QUERY_RUNTIME.md) for signed `quotaKey`, limits and operational boundaries.

### Revoke one login

`POST /dashboards/:id/embed/sessions/revoke` / `revokeEmbedSessions(id, target)` requires `embeds:write` with source access. `target` is exactly `{sessionId: UUID}` or `{accessKey: string}`; the result is `{dashboardId, revoked: number}`. New `createEmbed` results contain `sessionId`; input accepts optional trusted `accessKey`. This is separate from dashboard-wide revocation and query `quotaKey`. See [logout, expiry, rotation and recovery](../EMBEDDING.md#end-access-immediately).

### Conditional updates and author diagnostics

Dataset, semantic-view and dashboard PUT requests require the observed `If-Match` condition. Missing conditions return 428 `PRECONDITION_REQUIRED`; stale conditions return 412 `REVISION_CONFLICT`. SDK callers pass `expectedVersion`, or the dashboard definition’s `expectedRevision`. Never replace a stale version without merging. See [editing baselines](../ASSET_AUDIT.md#preserve-the-editing-baseline).

`POST /query/diagnose` / `diagnoseQuery(queryExecution)` executes an author query and returns an `AuthorDiagnostic` report with outcome, captured SQL/parameter types, request timings and safe driver diagnostics. Requires `datasets:read` + `queries:execute` and source access. It returns no bound values or result rows and is inaccessible to embeds. [Report fields and examples](../QUERY_RUNTIME.md#diagnose-an-author-query).

## Custom chart queries

[Use your own charts with governed metrics](https://flashboard.mintlify.app/embedding#use-your-own-chart-library) · Render a signed metric in your own KPI, ECharts panel or table. Read the authorized catalog, reconcile totals with the saved view and reuse the result when switching renderers.

Read `analyticsCatalog` before using `queryAnalytics`. Restrict the signed view, metrics, dimensions, filters and time grains. Verify totals against the saved chart and deny an out-of-scope field. Reuse results across renderers. A fixed chart filter does not constrain new groupings.

See the [JavaScript example](https://github.com/NexusFox88/FlashBoard/tree/v0.8.1/examples/analytics) for the request and comparison fields.
