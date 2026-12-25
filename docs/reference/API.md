# API and SDK

On main only, use [GET /api/operations](../QUERY_RUNTIME.md#collect-operations) with a dedicated operations reader to export terminal outcomes.

## Embed API by task

For a fixed chart, [query the saved chart](../embed/query-chart.md). If your users choose the grouping or metric, use [`queryAnalytics`](../QUERY_ANALYTICS.md). Switching the same grouped rows from chart to table needs no additional API call.

[Separate coding agent permissions from viewer issuance](../AGENT_EMBEDDING.md) or [query a semantic metric and reuse its rows](../QUERY_ANALYTICS.md).

- [Create an embed session](../embed/create-embed-session.md)
- [Renew an iframe session](../embed/renew-embed-session.md)
- [Revoke an embed session](../embed/revoke-embed-session.md)
- [Remove a customer's dashboard access](../embed/revoke-user-access.md)
- [Enforce tenant row filters](../embed/row-level-security.md)
- [Configure iframe and React origins](../embed/allowed-origins.md)
- [Query a saved chart](../embed/query-chart.md)
- [Control dashboard CSV exports](../embed/export-permissions.md)
- [Listen for iframe query completion](../embed/iframe-events.md)
- [Link to a private dashboard view](../embed/deep-links.md)

For the 0.6.0 browser SDK see [order actions](../EMBEDDING.md#open-an-order-from-a-dashboard-row) and [private return links](../EMBEDDING.md#return-to-the-same-view-after-closing-an-order). Your backend owns the destination and bookmark endpoints.

Use the TypeScript client when integrating FlashBoard into your backend. Use HTTP directly when your application runs in another language. Both expose the same saved connections, datasets, dashboards and embed sessions.

## Create a client

```sh
npm install --registry=https://registry.npmjs.org @flash_board/client@0.6.0
```

```ts
import { createClient } from "@flash_board/client";

// Backend code. These values come from your private configuration.
const client = createClient({
  baseUrl: process.env.FLASHBOARD_URL!,
  token: process.env.FLASHBOARD_ADMIN_TOKEN!,
  timeoutMs: 30_000,
});

const connections = await client.listConnections();
```

`baseUrl` is the service origin without `/api`. `token` accepts a string or a function returning the current token. `timeoutMs` is optional, from 1 to 300000 milliseconds. Requests are not automatically retried.

For HTTP, send `Authorization: Bearer TOKEN` and `Content-Type: application/json` when providing a body. Successful requests return the resource directly, without a `data` wrapper.

## Resources

| Resource      | What it represents                                                                |
| ------------- | --------------------------------------------------------------------------------- |
| Connection    | A saved database connection. Responses omit the source credential.                |
| Dataset       | An explicit set of reporting fields from a connection. Queries refer to its ID.   |
| Dashboard     | Saved charts, layout and interactive filter definitions.                          |
| Embed session | Short-lived read access to one dashboard, constrained by origins and row filters. |

An admin credential can author resources. An embed token can read its dashboard and query its saved charts; it cannot connect databases, author queries or edit definitions.

## Authoring endpoints

All paths below start with `/api` and require admin authorization, except health.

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

Retrieve JSON Schema from `GET /api/schemas/:name`, or `client.getInputSchema(name)`. Names are `connection`, `dataset`, `query`, `dashboard` and `embed`. The schema package also exports TypeScript types and Zod validators.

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

## Updates and errors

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

### Server-enforced review in 0.6.0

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

See the [JavaScript example](https://github.com/NexusFox88/FlashBoard/tree/v0.6.0/examples/analytics) for the request and comparison fields.
