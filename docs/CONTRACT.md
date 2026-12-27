# V1 implementation contract

Service identity: [service credentials](SERVICE_CREDENTIALS.md) add scoped administrative identities with explicit connection boundaries, while the bootstrap token retains credential administration. The persisted envelope is now version 26 (revocable embed sessions; version 25 introduced draft and release transactions; version 24 introduced bounded asset history; version 23 introduced semantic lookups; version 22 introduced runtime grain enforcement; version 21 introduced opt-in chart explanations; version 20 introduced time drill; version 19 introduced category/source drill; version 18 introduced mapped dimension controls; version 17 introduced comparison controls; version 16 introduced window metrics; version 15 introduced calendar filling; version 14 introduced comparison time series; version 13 introduced period comparisons; version 12 introduced current/rolling/instant ranges; version 11 introduced date controls; version 10 introduced date ranges; version 9 introduced configurable week starts; version 8 introduced reporting timezones; version 7 introduced calculated metrics; version 6 introduced semantic views; version 5 introduced SQL datasets and version 4 introduced asset revisions and audit); historical versions migrate through the shared parser.

Node >=22, TypeScript strict, npm workspaces, ESM. Original implementation, no legacy dependencies.
Packages @flash_board/schema, @flash_board/client, @flash_board/react; apps/server and apps/playground; packages/cli.
Shared imports use workspace names. Build schema → client → React → CLI with tsc; package exports resolve compiled dist JavaScript and declarations. Vite builds the playground. Run build after modifying package sources.

Server HTTP port 4170. Playground Vite 4173 proxy /api ->4170. API JSON success returns resource directly; error {error:{code,message,details?}}. Admin requests Authorization: Bearer ADMIN_TOKEN. Embed requests Authorization: Bearer signed capability. Credentials never returned. JSON limited to 1MB. Default admin token must be configured (test env can explicitly set synthetic values).
GET /api/health -> {status:'ok'}
POST /api/connections {name,connectionString} -> {id,name}; encrypt persisted connection strings with server encryption key. POST /api/connections/:id/test -> {ok:true}; GET /api/connections -> array of public records.
GET /api/connections/:id/catalog -> {tables:[{schema,name,columns:[{name,type}]}]} (user schemas only).
POST /api/datasets {name,connectionId,schema,table,columns:string[]} -> {id,name,connectionId,schema,table,columns:string[]}; verify catalog relation/columns on create. GET /api/datasets -> same array.
POST /api/query Query -> QueryResult, admin only. Embed querying only through dashboard chart endpoint below.
POST /api/dashboards DashboardInput -> Dashboard; GET /api/dashboards -> Dashboard[]; GET /api/dashboards/:id -> Dashboard (admin or token for that dashboard). POST /api/dashboards/:id/read is the equivalent read operation used by the client so same-origin browsers send Origin.
PUT /api/dashboards/:id DashboardInput -> Dashboard (admin only).
POST /api/dashboards/:id/charts/:chartId/query {filters?:Filter[]} -> QueryResult (admin or embed). Query selected from persisted chart; never accept client-supplied dataset or SQL. Combine chart filters AND user filters AND signed row filters. User filter fields must occur in dashboard.filters. token row filters apply to all charts; mint validates each field is valid in every chart dataset, reject otherwise.
POST /api/dashboards/:id/embed {expiresIn?:number,allowedOrigins:string[],rowFilters?:Filter[]} -> {token,expiresAt,url} (admin only). Max3600 sec/default900. url = configured PUBLIC_APP_URL (default http://localhost:4173) + /embed/:id#token=... . token dashboard bound. Require at least one valid exact HTTP(S) origin, enforce Origin for embed API browser requests. Do not authorize by origin alone. Bearer token grants read only. Query timeouts 5sec, row limit <=1000, connection timeout3sec, transaction READ ONLY. Server startup config: ADMIN_TOKEN, TOKEN_SECRET, CONNECTION_KEY (32byte base64), DATA_DIR, PORT, PUBLIC_APP_URL; secrets required, no insecure production defaults.

Types:
Filter {field:string,op:'eq'|'neq'|'gt'|'gte'|'lt'|'lte'|'in',value:string|number|boolean|null|Array<string|number|boolean|null>}
Metric {field?:string,op:'count'|'sum'|'avg'|'min'|'max',as:string}
Query {datasetId:string,dimensions?:string[],metrics?:Metric[],filters?:Filter[],orderBy?:{field:string,direction:'asc'|'desc'}[],limit?:number}
QueryResult {columns:string[],rows:Record<string,unknown>[],rowCount:number,truncated:boolean}
Chart {id:string,title:string,type:'bar'|'line'|'table'|'metric',query:Query,x?:string,y?:string}
DashboardInput {title:string,description?:string,charts:Chart[],filters?:{field:string,label:string,type:'text'|'number',op?:'eq'|'gte'|'lte'}[]}
Dashboard = DashboardInput & {id:string,createdAt:string,updatedAt:string}
Schema package provides Zod schemas named filterSchema/querySchema/dashboardInputSchema/embedInputSchema and exported TS types above. Defaults optional arrays handled by server. Additional connection/dataset validation server responsibility.

Client exports createClient({baseUrl,token}) with connection/catalog/dataset/query/dashboard/embed methods corresponding API; token can string or ()=>string; typed ApiError. React exports DashboardView({dashboard,client,onFilterChange?}) and EmbeddedDashboard({dashboardId,baseUrl,token}); handles loading/error, filters query all charts, table data drilldown, responsive charts via SVG, no unsafe HTML. DashboardView uses client.queryChart. Empty data explicit, values rendered safely. Iframe /embed/:id reads hash token and clears hash; no admin controls in embed.

Playground: connection form password input (no persistence browser), catalog -> dataset, dashboard JSON editor validatable, list/load dashboard, preview, mint embed and show iframe integration snippet. Admin token entered password and kept memory/session only (prefer memory). No simulated success/data in production flows. Default example JSON must match actual dataset created by example script. Shared filter country text; charts country count and monthly revenue possible.
CLI: uses FLASHBOARD_URL/FLASHBOARD_ADMIN_TOKEN (BASE_URL/ADMIN_TOKEN fallbacks), connect from PG_CONNECTION_STRING, init <new-directory> scaffolding, example, catalog, dataset, query, chart query, dashboard validate/create/update, embed; FLASHBOARD_TOKEN/FLASHBOARD_ORIGIN allow scoped chart verification; machine-readable JSON stdout, errors stderr/nonzero. Prefer compact commands with JSON file input; never print credentials.

### Date/time dimensions

Queries optionally accept `timeDimensions: [{field, grain, as}]`, with grain one of hour/day/week/month/quarter/year. The output alias `as` can be used by chart x/y and orderBy. PostgreSQL executes UTC date_trunc over date/timestamp values; timestamp values without a timezone are interpreted as UTC. Weeks start Monday. Null timestamps produce a null bucket. With metrics, date buckets participate in GROUP BY alongside regular dimensions. Without metrics, the request projects the bucket for each row without implicit deduplication.

Example: `{datasetId:"events",timeDimensions:[{field:"occurred_at",grain:"month",as:"period"}],metrics:[{field:"amount",op:"sum",as:"total"}],orderBy:[{field:"period",direction:"asc"}]}`. Set a line chart's x to period and y to total. Filter on the registered original timestamp field (e.g. gte start, lt exclusive end); bucket aliases are output names, not source or authorization fields. Timestamp results serialize as ISO strings. Optional reporting timezones are described in [reporting timezones](REPORTING_TIMEZONES.md). FlashBoard supports explicit [calendar filling](CALENDAR_FILL.md) and [period comparisons](COMPARISON_WINDOWS.md); both are included in public 0.2.0 on their documented supported routes.

### Resource deletion

Admin-only DELETE /api/dashboards/:id, /api/datasets/:id and /api/connections/:id return `{deleted:true,id}`. Missing resources return 404 NOT_FOUND. A referenced dataset or connection returns 409 RESOURCE_IN_USE with `details.dependents` entries `{type,id,name}`. There is no implicit cascade. Update/remove dependent dashboards before deleting a dataset; delete dependent datasets before deleting a connection. Only Flashboard metadata is deleted, never tables or records in the source database.

Deletion checks and state changes run within the same serialized metadata operation. Dataset registration rechecks connection existence after external catalog discovery. Dashboard writes recheck dataset references at commit time. A deleted dashboard becomes unreadable by its previously issued embed tokens. Deletion does not cancel an already running database query; subsequent requests use the new state. Deletions persist across server restarts.

### CSV export

The client exposes `exportChart(dashboardId, chartId, filters?)`, returning `{format:"csv",content,columns,rowCount,truncated}`. It uses the existing persisted-chart query endpoint, so embed scope, origin, row policies, query limits and user filters apply identically. There is no privileged export query path. `queryResultToCsv(result)` is also exported for applications formatting an already authorized result.

CSV uses UTF-8 text, CRLF record separators, quoted fields and doubled quotes. Null/missing values become empty fields. Text that could be interpreted as a spreadsheet formula is prefixed with an apostrophe, including headers; numeric JavaScript values are preserved. PostgreSQL numeric strings that start with minus may be neutralized as text. Use the structured query JSON if exact original text/type fidelity is required. Objects serialize as JSON text. Exports contain only the bounded result (maximum 1,000 rows), not an unbounded database dump; always check truncated.

CLI: `flashboard chart export DASHBOARD_ID CHART_ID new-file.csv [filters.json|-]`. The file is created with mode 0600 and exclusive creation; existing files are never overwritten. stdout stays JSON metadata including truncated and a warning when applicable. Data is written only after query authorization succeeds. Output errors return OUTPUT_EXISTS or OUTPUT_ERROR. Embed sessions can use this command with FLASHBOARD_TOKEN and FLASHBOARD_ORIGIN. Users must choose where to retain sensitive exported data.

The React renderer includes Download CSV in each nonempty chart's footer. It serializes the currently displayed authorized result, so it preserves the exact visible snapshot without issuing another query. During loading/error states the control is absent. Truncated results show Download limited CSV and a status warning. Already displayed data remains exportable even if the original session subsequently expires, just as it remains visible; the download does not grant new data access. Browser download policy (including iframe sandbox allow-downloads) can prevent saving; the UI reports that download was started, not that the browser saved a file.

### Generated host renewal

The generic host issues sessions through its own backend; SESSION_TTL_SECONDS defaults to 900 and accepts integers 10–3600. session.mjs renews 20% before expiry, capped at a 60-second lead, deduplicates concurrent calls, retries failures after 1/2/4 seconds and then requires manual retry. Visibility restoration checks for near-expiry sessions. Page teardown cancels timers and ignores late results. Renewal assigns the new scoped URL to the existing iframe. The current renderer listens for hashchange, consumes and clears the token fragment, and revalidates it using the normal dashboard read API. For the same origin and dashboard path, filters and expanded panels remain mounted while fresh scoped queries run. Invalid credentials hide old content and show an error; late old-credential responses cannot overwrite fresh results. Changing origin/dashboard or remounting the iframe resets state. No postMessage protocol is required, and signed row policies remain enforced by the backend. This behavior is in the generated host, not automatically injected into arbitrary third-party iframe hosts.

### Connection maintenance

Admin-only `PUT /api/connections/:id` accepts a nonempty partial `{name, connectionString}` and returns only `{id,name}`. Client: `updateConnection(id, input)`. CLI: `flashboard connections update ID update.json` (or `-` for stdin). Keep credential input files private; do not put credentials in command arguments.

Credential replacement tests connectivity and discovers the new catalog before committing. Every registered dataset must still have its relation and selected columns accessible, otherwise 409 INCOMPATIBLE_CONNECTION includes datasetIds and preserves the old connection. This checks names/access, not type or business-semantic equivalence. DATABASE_ERROR redacts driver errors. Concurrent credential changes or dataset registration against an obsolete connection return 409 CONNECTION_CHANGED; retry after inspecting the new catalog. Concurrent deletion returns 404. Metadata updates are atomic within this server process.

Every credential replacement, even resubmission of the same URI, revokes existing embed sessions for dashboards using that connection by advancing their revisions. Mint fresh sessions afterward. Renaming alone preserves sessions; unrelated dashboards are unchanged. Already running queries and displayed/exported data are not recalled. Updating the stored URI does not rotate credentials in the source database itself. Dataset maintenance is described below.

### Server lifecycle

`createServer` owns an exclusive DATA_DIR writer lease from metadata loading until the server closes and all HTTP handlers drain. Duplicate starts fail. A server instance supports one listen attempt; create a new instance after close or startup failure. The executable handles SIGINT/SIGTERM gracefully. Unclean termination leaves a lock requiring explicit operator recovery; see DEPLOYMENT.md. This provides single-writer protection, not multi-process shared metadata.

### Dataset maintenance

Admin `PUT /api/datasets/:id` takes the complete DatasetInput `{name,connectionId,schema,table,columns}` and preserves the dataset ID. Client `updateDataset(id,input)` and CLI `datasets update ID file|-` expose it. Catalog discovery verifies the proposed source, relation and unique columns. Existing saved queries, filter controls and chart axes must remain valid or 409 DATASET_IN_USE returns dashboardIds. Catalog mismatch returns INVALID_DATASET. Concurrent dataset/connection changes return DATASET_CHANGED or CONNECTION_CHANGED; reload and retry. Removing a dataset during the operation returns 404.

Source, relation or ordered-column changes revoke all affected dashboard embed sessions, including sessions whose row-policy-only field was removed. Name-only changes preserve sessions. Fresh sessions must pass row-policy field validation again. Metadata changes do not alter source tables; type and business-semantic equivalence across sources are not inferred. Updates persist across restarts.

### Connector discovery and routing

Admin GET /api/connectors and client listConnectors return `{id,schemes}[]`. CLI `connectors` exposes the same list. `connect NAME` reads FLASHBOARD_CONNECTION_STRING, falling back to PG_CONNECTION_STRING for existing integrations. See CONNECTORS.md for registered adapter contracts, actual backend coverage and limitations.

Connector discovery descriptors now include `capabilities: {aggregates,timeGrains,filterOperators,maxRows} | null`, with shared ConnectorDescriptor and ConnectorCapabilities types. Admin `GET /api/connections/:id/connector`, client getConnectionConnector(id), and CLI `connections connector ID` identify an existing connection without exposing its encrypted source configuration. UNSUPPORTED_QUERY indicates that a declared adapter capability was exceeded; see CONNECTORS.md for details and legacy null semantics.

### Agent input discovery and preflight

Admin GET /api/schemas returns `{names}`. GET /api/schemas/:name returns `{name,schema,requiresServerValidation:true}` for query, dashboard, connection, dataset or embed. The schema is JSON Schema generated from the same Zod definitions used by request validation. It describes structural constraints; custom cross-field rules, registered dataset fields, source permissions and connector behavior require server/runtime validation. Do not treat JSON Schema acceptance as authorization or a successful database query.

Admin POST /api/query/validate accepts Query and returns `{valid:true,datasetId,outputFields,databaseExecuted:false}`. POST /api/dashboards/validate accepts DashboardInput and returns `{valid:true,charts:[{id,datasetId,outputFields}],databaseExecuted:false}`. Both use current metadata and adapter validation without catalog discovery, query execution or metadata writes. Dashboard preflight uses the same validator as create/update, including filter controls and chart axes. Existing NOT_FOUND, INVALID_COLUMN, UNSUPPORTED_QUERY and VALIDATION_ERROR responses provide repair feedback. These checks do not verify source liveness, SQL data types, permissions or runtime results, and do not reserve metadata against later changes. Normal create/update/query operations validate again.

Client methods: listInputSchemas, getInputSchema, validateQuery, validateDashboard. CLI: `schemas`, `schema NAME`, `query validate file|-`, `dashboard check file|-`. These contact the configured service with admin authorization. Existing `dashboard validate file|-` remains offline structural/cross-field validation and cannot check dataset references or adapter support. Embed credentials cannot discover authoring schemas or invoke preflight.

### Explicit null ordering

Each query.orderBy entry accepts optional `nulls: "first" | "last"`, independently of direction. Example: `{field:"revenue",direction:"desc",nulls:"last"}`. This controls the placement of SQL NULL, not zero or empty strings. It works with projected fields, aggregate aliases and time-bucket aliases; ordering applies before result limiting. Multiple order entries are applied in their specified order. Equal sort keys still need a further tie-breaker if deterministic selection is required.

If nulls is omitted, backend-native behavior is preserved for existing queries. For portable dashboards, explicitly choose null placement. PostgreSQL/DuckDB use native NULLS FIRST/LAST. MySQL sorts the projected result through a derived table so null tests refer to output aliases, including aggregate aliases that overlap source column names. No nulls are converted to zero or an arbitrary sentinel.

Built-in connectors advertise capabilities.nullOrdering=true. A custom adapter with a non-null capability declaration must explicitly declare nullOrdering=true before it accepts this option; otherwise UNSUPPORTED_QUERY includes unsupportedNullOrdering=true. A legacy adapter with capabilities=null retains its own validation responsibilities. Live query/dashboard JSON Schemas include the option automatically.

### Distinct counts and aggregate-result filters

Metrics support `count_distinct` with a required source field: `{field:"customer_id",op:"count_distinct",as:"customers"}`. This counts distinct non-NULL values of one column; it is not an approximate count or a multi-column distinct operation. On empty input it returns zero.

Query optionally accepts `aggregateFilters: Filter[]` (maximum 30), whose fields must be metric output aliases from the same query. These predicates are ANDed after aggregation and before ordering/limiting. Ordinary query filters, user dashboard filters and signed row restrictions remain before aggregation. Example:

```json
{
  "datasetId": "orders",
  "dimensions": ["country"],
  "metrics": [
    { "field": "customer_id", "op": "count_distinct", "as": "customers" },
    { "field": "revenue", "op": "sum", "as": "revenue" }
  ],
  "aggregateFilters": [{ "field": "customers", "op": "gte", "value": 10 }],
  "orderBy": [{ "field": "revenue", "direction": "desc", "nulls": "last" }]
}
```

The compiler implements aggregate predicates in an outer query over the aggregated projection, avoiding dialect differences in HAVING alias resolution. Predicate values remain bound parameters. Source columns, dimensions and time aliases cannot be used as aggregate-filter fields unless they are also a valid metric alias; source predicates belong in filters. Empty input without grouping still has SQL aggregate semantics: count/count_distinct return zero, sum/avg/min/max return NULL, and aggregateFilters may retain or remove that aggregate row. Existing null/IN filter rules apply.

Built-in adapters advertise count_distinct in aggregates and aggregateFiltering=true. Declared custom adapters must opt into aggregateFiltering; unsupported use returns UNSUPPORTED_QUERY with unsupportedAggregateFiltering=true. Live schemas and preflight validate the new fields. Aggregate filters are part of the authored, persisted query; embed user-filter requests cannot rewrite them or supply arbitrary aggregate queries.

### Conditional dashboard updates

A dashboard's updatedAt is its revision. GET/read, create and update responses expose the same value as a quoted ETag. Authorized PUT /api/dashboards/:id requires If-Match containing one quoted updatedAt revision or a numeric asset version such as "v7". Wildcards, weak tags, lists and unquoted revisions return 400 INVALID_PRECONDITION; this API deliberately supports only exact revision comparison. CORS allows If-Match and exposes ETag on authorized responses.

The comparison happens inside the serialized metadata commit. A mismatch returns 412 REVISION_CONFLICT with details.currentRevision, without writing metadata or revoking existing embed sessions. Reload the dashboard, merge intended changes with the current definition, and retry using its new revision. Do not automatically repeat the old full document with the new revision; that would overwrite the other author's changes. Successful writes advance the revision and revoke previous embed sessions as before. Dataset/connection changes that advance dashboard revisions also cause stale authoring requests to conflict. Requests without If-Match return 428 PRECONDITION_REQUIRED. Dataset and semantic-view replacements also require their numeric asset version.

SDK: `client.updateDashboard(id, definition, {expectedRevision: saved.updatedAt})`. CLI: `flashboard dashboard update ID definition.json --if-revision UPDATED_AT`. The revision is obtained from dashboard get/list; definition.json remains DashboardInput without id/createdAt/updatedAt. Updates require the administrator or the corresponding scoped write credential. This guards a single metadata resource; it is not a multi-resource transaction or automatic merge system.

### Live dataset checks

Admin POST /api/datasets/:id/check takes no body (or an empty object), reads the source catalog and returns DatasetCheck: `{datasetId,checkedAt,status,relationAvailable,missingColumns,availableColumns,unregisteredColumns,dependentDashboards}`. status is ok or drifted. availableColumns carries current `{name,type}` values; dependentDashboards contains `{id,title,chartIds}` for all saved dependents, not just charts proven broken. Client: checkDataset(id). CLI: `flashboard datasets check ID`.

A missing/inaccessible catalog relation or missing registered column produces a successful diagnostic response with status drifted. Newly discovered columns are reported but never auto-registered. A source connection/catalog failure instead returns DATABASE_ERROR; it is not evidence of a missing relation. Successful CLI diagnostics exit zero for either status, so automation must inspect status; request/connection errors exit nonzero. Unknown datasets return NOT_FOUND.

Checks do not execute report queries, write metadata, revoke embed sessions, or return connection credentials. Concurrent dataset or credential changes during discovery yield DATASET_CHANGED or CONNECTION_CHANGED; retry with the new metadata. Concurrent deletion returns NOT_FOUND. Results are an observation, not a lock on the external schema. Source types are reported as currently observed; the current metadata has no historical type baseline, so type changes, view semantics, SELECT permission at execution time, data correctness and query cost are not certified by status ok. Continue with preflight and bounded execution when validating a complete dashboard.

Repair by reviewing dependent dashboards, then using the existing dataset update API where compatible. Never silently remove fields, expand registered columns or delete dependent dashboards based on a check result.

Metadata mutations can return HTTP 503 with `METADATA_WRITE_FAILED` (replacement did not complete), `METADATA_COMMIT_UNCERTAIN` (replacement visible but durability unconfirmed), or `METADATA_UNAVAILABLE` (writes disabled). After an uncertain commit, inspect/read back resources and recover storage before retrying; requests are not idempotent by default. See DEPLOYMENT.md for recovery.

The React EmbeddedDashboard component likewise accepts a refreshed `token` prop without losing filter/panel state when `baseUrl` and `dashboardId` stay unchanged. Dashboard validation and query refresh may show a brief loading state; preservation does not mean stale data stays visible or that expired credentials remain valid. Session issuance status in the generated host describes the backend's response, not an acknowledgement that every chart query succeeded.

## Database failure diagnostics

Database operations retain HTTP 422 and top-level `DATABASE_ERROR`. Their safe `details` now contain `{reason,retryable}`. `reason` is one of `authentication`, `permission`, `connection`, `tls`, `source_changed`, `invalid_query`, `timeout`, `cancelled`, `resource_limit`, `unavailable`, or `unknown`. Only `unavailable` currently sets retryable=true; this is a hint for bounded retries of read operations, not a guarantee of success or authorization to replay metadata mutations. No automatic retry is added to the client.

The client exposes `ApiError.databaseFailure`, validated against the shared DatabaseFailure schema; it is undefined for other errors, older servers without details, or malformed details. CLI errors retain the same JSON structure on stderr and a nonzero exit status. Embedded chart queries use the same safe diagnostics. Authentication of the Flashboard request is still represented by the existing HTTP 401/403 errors; `DATABASE_ERROR` authentication/permission reasons refer to the upstream data source.

Reason mapping uses exact allowlisted structured PostgreSQL, MySQL, ClickHouse and Trino codes, selected Node transport codes, and explicit adapter limits. It never parses driver messages, emits original codes/messages/stack/SQL/hostnames, or returns arbitrary nested causes. PostgreSQL 57014 means cancelled (it does not prove a timeout). DuckDB's explicit interruption deadline is timeout, but native DuckDB failures without a stable code stay unknown. Unknown/new server codes and unclassified driver timeouts stay unknown rather than being guessed. This is deliberately not an exhaustive classification of each vendor's errors.

Trusted custom adapters can throw DataSourceFailure from apps/server/src/data/failure.ts. Their driver-specific code strings are not interpreted as PostgreSQL/MySQL errors. Custom adapter code remains trusted; its ApiError instances retain the pre-existing explicit API-error behavior.

## Parent framing policy

ServerConfig.embedParentOrigins?: string[] and EMBED_PARENT_ORIGINS (JSON array) configure deployment-wide frame-ancestors headers on built `/embed/:id` GET/HEAD responses. An omitted list preserves unrestricted framing; an empty list denies all frames. Studio `/` denies framing regardless of the embed list. Config validation rejects wildcard/directive injection and non-origin URLs before opening the metadata store. Request Origin/Referer headers never select or broaden the policy. This does not change signed claims, CORS, database permissions or renderer authorization, and is enforced by browsers rather than API clients. Separate frontend hosts must supply their own matching HTTP policy.

## Offline recovery in 0.3.0

`backup restore` requires the snapshot's original `CONNECTION_KEY`. It checks saved connection credentials before creating the destination. Missing or malformed keys return `INVALID_KEY`. A failed credential check returns `CREDENTIAL_VERIFICATION_FAILED`. The restore report includes `credentialsVerified`, `disabledServiceCredentials` (newly revoked grants) and `discardedEmbedSessions` (stored session records removed). The source remains unchanged.

Before reconnecting the host, rotate `ADMIN_TOKEN` and `TOKEN_SECRET`, set `PREVIOUS_TOKEN_SECRETS` to `[]` and authorize fresh grants using current membership. See the [recovery checklist](DEPLOYMENT.md#restore-into-a-separate-directory).

## Viewer operations in 0.3.0

Dashboard definitions and live or draft embed policies accept a strict `permissions` object. [Viewer operations](EMBEDDING.md#give-customers-summaries-and-finance-teams-order-details) lists the boolean grants. Unknown keys fail validation. The server intersects supplied policies, filters both dashboard read routes and checks direct chart requests before executing SQL. A saved comparison still runs with its authored defaults. `details: false` excludes every query without aggregate or semantic metrics, regardless of chart type. Restricted dashboards may return an empty chart list. Author reads retain the full definition.

An opaque `viewerScope` on viewer reads determines whether interaction history may survive renewal. Pass a unique verified `accessKey` per login to distinguish users with identical row access. Do not use the scope for authorization. Matching login keys with a changed scope replace older sessions on the same dashboard and issuer, separately for each draft. Existing sessions without login keys require explicit revocation or expiry.

The client export operation includes `application/vnd.flashboard.export+json` in Accept. Disallowed requests receive `403 VIEWER_OPERATION_DENIED` before query execution. Normal query responses include `exportCsv: false` when downloads are disabled. This restricts first-party export tools only. Control data disclosure at the source and in the signed row policy. Grants `stateControls`, `statePaths` and `actions` default to empty or false. State sharing additionally requires a signed control origin.

## Revoke dashboard embed sessions

Admin-only `POST /api/dashboards/:id/embed/revoke` accepts an empty JSON object (or no body) and returns `{dashboardId,revision,revoked:true}`. Client `revokeEmbeds(id)` and CLI `flashboard dashboard revoke-embeds ID` expose the same operation. Unknown dashboards return 404 NOT_FOUND; embed tokens cannot call it. Unexpected body fields are rejected, including a token field: this is explicitly a dashboard-wide operation, not individual-token revocation.

The mutation advances the persisted dashboard updatedAt revision monotonically under the metadata store's exclusive write queue. It preserves chart definitions, filters, title, IDs and source data. All tokens bound to earlier revisions fail subsequent authorization with FORBIDDEN, including read, chart-query and CSV paths. Other dashboards are unaffected. Revocation survives server restart and causes stale If-Match edits to fail rather than overwrite the new revision. A fresh embed can be issued against the current revision; an authorized host's automatic renewal can likewise issue fresh access. To terminate a user's continuing access, the host must also stop authorizing that user or issuing sessions.

Already authorized in-flight requests may finish, and already displayed/downloaded data cannot be recalled. The operation does not cancel database jobs, enumerate tokens or report a revoked-token count. Retrying it advances the revision again and can invalidate newly issued sessions: inspect the current dashboard revision after an uncertain response, rather than blindly replaying. Existing metadata failure/uncertain-commit handling applies. No token format or storage migration is required.

## Exclusion filters

`Filter.op` now includes `not_in`, accepting an array of up to 100 scalar values, exactly like `in`. Both array operators reject scalar values; other operators still reject arrays. It is available in query.filters, query.aggregateFilters, signed embed rowFilters, and interactive chart filters on exposed fields. Built-in connector descriptors advertise not_in; declared custom adapters without it reject such queries before execution, including signed restrictions.

`not_in` is the two-valued complement of Flashboard's `in` membership semantics, including explicit NULL membership. It does not directly inherit SQL's UNKNOWN behavior for a NULL inside NOT IN. Examples for a nullable field:

| Exclusion array | Matching rows                        |
| --------------- | ------------------------------------ |
| `[]`            | All rows (no exclusion)              |
| `["US"]`        | Values other than US, including NULL |
| `["US", null]`  | Values other than US, excluding NULL |
| `[null]`        | Non-NULL values only                 |

The compiler binds non-NULL values and emits explicit IS NULL/IS NOT NULL branches. Identifiers stay registered and quoted. Row restrictions still apply before aggregation; aggregate exclusions refer only to metric aliases. Combining filters remains AND, so a viewer cannot override a signed exclusion. An empty signed exclusion excludes nothing; it is not a tenant allowlist. This change adds an API/agent query operation; the existing single-value renderer filter controls are unchanged.

### Ordered pagination

Query accepts optional integer offset (0–100000); positive offsets require nonempty orderBy. Limit remains 1–1000, with one extra probe row for truncated. Built-in connector descriptors advertise pagination; custom declared capabilities must explicitly opt in. Use a unique combination of ordering fields for stable page boundaries. Offset pagination is not a cross-request snapshot: concurrent source updates can shift rows, and high offsets can be expensive.

Chart query body is strict `{filters?: Filter[], page?: number}`; page is a zero-based integer. The server computes offset = saved query offset + page \* saved query limit (default limit 1000), validates the resulting offset, and always ANDs signed row policies and interactive filters. It accepts no client dataset, SQL, limit or sort overrides. `schema chartQuery` publishes this input for agents. SDK queryChart/exportChart accept a fourth `{page}` argument. CLI `chart page DASHBOARD_ID CHART_ID PAGE [FILTERS_FILE|-]` works with admin or scoped credentials.

Ordered table charts show Previous/Next controls and page numbers. Filter, dashboard-definition or credential changes reset to page one and discard stale responses. Empty/error pages retain backward navigation. UI CSV exports only the visible page, with the page number in its filename; SDK export defaults to page zero unless specified. Plot/metric data details remain the same bounded result as the plot, without separate pagination.

### Aggregate ratios

Query optionally accepts `ratios: [{numerator, denominator, as, scale?}]` (at most 20). Numerator and denominator reference existing base metrics by alias, never raw SQL, dimensions or other ratios. Scale defaults to 1 and must be finite between 0 and 1,000,000; use 100 for a percentage. Output includes the base metrics plus ratio aliases. Output aliases must remain unique. Ratios can be chart x/y, orderBy or aggregateFilters fields. Connector descriptors advertise ratioMetrics; a custom adapter with declared capabilities must explicitly opt in.

Example: metrics `[ {op:"sum",field:"revenue",as:"revenue"}, {op:"count",as:"orders"} ]`, ratios `[ {numerator:"revenue",denominator:"orders",as:"average_order"} ]`. Row filters and signed policies apply first, aggregates run next, ratios derive from the aggregate results, then aggregate filters/order/pagination apply. NULL operands or zero denominators produce NULL, including empty input. Ratios use approximate floating-point arithmetic; base metric transport is unchanged. This is not exact financial arithmetic, a window-function percentage of total or an arbitrary formula language. Conditional inputs use metric filters described below. Extreme floating-point overflow follows the backend's existing error/result behavior.

### Conditional aggregates

Each metric accepts optional `filters: Filter[]` (at most 10), using the same eight structured operators and registered source columns as row filters. Conditions within one metric are ANDed. They restrict that aggregate's input with a CASE expression; they do not remove rows from other metrics or override query/interactive/signed row policies. All six aggregate operators support this form. An empty condition list preserves the original metric behavior.

Example: metrics `[ {op:"sum",field:"revenue",as:"total"}, {op:"sum",field:"revenue",as:"us",filters:[{field:"country",op:"eq",value:"US"}]} ]`, ratios `[ {numerator:"us",denominator:"total",as:"us_percent",scale:100} ]`. Both aggregates operate within the authorized rows. A subsequent country=US interactive filter narrows both numerator and denominator.

COUNT without field counts matching rows. COUNT with field and count_distinct ignore NULL field values among matches. No matches produce 0 for counts and NULL for sum/avg/min/max, rather than an implicit zero. Grouped queries retain authorized groups even if an individual metric has no matches. Metric condition fields are dataset dependencies checked during metadata load and dataset changes. Connector capabilities advertise conditionalAggregates, and supported filter operators apply to metric conditions too. Metric where supports bounded all/any expression trees as described below; raw SQL and window functions are not accepted.

### Server-side SQL dialect extension

`compileQuery(query, dataset, authorizationFilters, dialect)` accepts a built-in dialect name or a trusted SqlDialect object. It returns `{text, values, limit}`; the SQL requests limit+1 rows to detect truncation. Query and authorization filter shapes and registered fields are validated before execution. Syntax strategies handle backend spelling; common code applies row policies before aggregation and applies aggregate predicates/order/pagination afterward. No new HTTP query field, raw SQL endpoint or client-loaded code is introduced. See CONNECTORS.md for callback responsibilities and executor requirements.

### Multi-series charts

Bar and line charts optionally accept `series: [{field, label?, color?}]` with 1–8 unique output fields. `x` is required when series is present; use either `y` or `series`, never both. Labels are 1–100 characters; colors are six-digit hex values. Metric/table charts reject series. Server preflight, save/update, metadata loading and dataset-change checks require every series field to remain in the query outputs. Series definitions are included in the machine-readable dashboard schema and saved dashboard; no additional database capability is needed.

Example chart fields: `type: "bar", x: "country", series: [{field:"revenue",label:"Revenue"},{field:"qualified_revenue",label:"Qualified",color:"#087f74"}]`. The query must project country and both metric aliases. All indicators come from one scoped query result, so signed and interactive restrictions apply equally.

Bars are grouped by returned category, and lines share a single numeric axis with distinct line patterns and a wrapping legend. Rows retain query order; use orderBy for chronological lines. NULL, missing, blank, boolean and non-finite values are not plotted; line gaps are not bridged. Zero is a real plotted value. Numeric strings are converted only for plotting; SVG geometry is approximate, while tooltips, data details and CSV retain original result values. All series share the same units/axis; separate axes, stacked charts and pivot-generated series are not implemented. Overlapping points may obscure each other visually; the legend, keyboard-focusable points and data table remain available.

Clicking or pressing Enter/Space on a point opens data details and applies its x value only when x is an exposed dashboard filter. This does not add arbitrary source filters. CSV includes all original result columns, not only the plotted series. Existing single-y charts remain valid.

### Boolean filter expressions

Structured queries accept optional `where`, metrics accept optional `where`, and queries accept optional `aggregateWhere`. Each expression is either an existing Filter leaf, `{all: [expressions]}` (AND) or `{any: [expressions]}` (OR). Groups must contain 1–10 children; at most four nested group levels and 100 expression leaves across all three scopes in one query are accepted. Empty groups, raw SQL, ambiguous objects and deeper trees are rejected. Existing flat filters remain valid and are ANDed with the corresponding expression.

Example source predicate: `where: {any: [{field:"country",op:"eq",value:"US"}, {all:[{field:"country",op:"eq",value:"CN"},{field:"revenue",op:"gte",value:1000}]}]}`. A metric's where restricts its CASE input within the authorized rows. aggregateWhere evaluates metric/ratio output aliases after aggregation and ratio calculation; source columns are not valid there. Its expression is ANDed with aggregateFilters before ordering/pagination.

Signed rowFilters and viewer filters remain flat, separate restrictions ANDed with the entire authored source expression. An OR branch cannot override those restrictions; the persisted chart query cannot be replaced by an embed caller. Nested identifiers are registered/quoted and values bound through the selected dialect. Existing leaf NULL and in/not_in semantics are unchanged; no general NOT operator is introduced. SQL three-valued comparisons remain relevant: a comparison with a NULL source value is not true unless the leaf explicitly tests/matches NULL.

Built-in adapters advertise filterExpressions. Declared custom capabilities must opt in, and every nested operator is checked; metric expressions additionally require conditionalAggregates, aggregate expressions require aggregateFiltering. Expression fields are persisted dataset dependencies. Agent JSON schemas use standard $defs/$ref to share repeated structures and stay compact; cross-field and total-size rules still require server preflight. The renderer's simple filter controls are unchanged: this adds authoring/query expressiveness, not an interactive condition-tree editor.

### Actionable validation diagnostics

API and offline CLI VALIDATION_ERROR details remain an array, now with entries `{code,path,pointer,message}`. Path is a string/number array; pointer is the equivalent escaped JSON Pointer (empty string means the document root). SDK ApiError.validationIssues validates and exposes this shape, returning undefined for other error categories, older servers or malformed details. Existing path/message consumers remain compatible.

Schema refinements identify the specific missing metric field, nested aggregate expression field, duplicate chart ID or duplicate series field. Correct the referenced input and preflight again; these diagnostics do not grant source access or certify SQL execution. Structural union failures can still point to the containing expression rather than a single leaf; consult the live schema to choose a valid shape.

At most 50 ordinary issues are returned, followed by an issues_truncated marker when needed. Messages are capped at 512 characters. Unknown-property diagnostics omit the submitted property names, and no Zod input values or union error trees are returned. The formatter is intended for the product's owned schemas, whose custom messages do not interpolate input values. Unrepresentable paths fall back to the root rather than reporting a false partial pointer. This bounds diagnostic output; it does not replace request-size limits or schema-depth limits.

### Literal text search

Filter op `contains` accepts a string of at most 4096 characters without NUL. It searches for a case-sensitive literal substring: `%`, `_`, brackets, backslashes and quotes are ordinary characters, never wildcard patterns or SQL. Empty strings match non-NULL text; NULL source or aggregate values do not match. Use variable-length text columns; numeric/binary casts, fixed-width CHAR padding and locale-specific normalization are not a portable contract. Unicode normalization, case folding, regular expressions and full-text ranking are not performed.

This operator works in source filters/expressions, conditional metrics, string-valued aggregate predicates, signed restrictions and exposed interactive filters. Existing restrictions remain ANDed outside authored OR groups. A dashboard text control may set `op: "contains"`; number controls reject it. The renderer sends typed text literally, while empty/whitespace-only controls remain inactive as before. A direct API contains-empty-string predicate is still a real non-NULL restriction.

Built-in connector filterOperators advertise contains. Custom declared capabilities must opt in, and a SQL strategy used with the common compiler must provide the optional contains(field, parameter) hook; legacy strategies remain valid for other operators and fail before execution when contains is requested. Input values stay bound separately from SQL. Preflight checks shape, registered fields and adapter capability; the real source column type is checked by the database at execution.

### HTTP admission and request bodies

MAX_HTTP_REQUESTS (64), MAX_HTTP_CONNECTIONS (256) and BODY_TIMEOUT_MS (5000) configure per-process handler/response slots, sockets and JSON body-read elapsed time. At HTTP capacity, 429 SERVER_BUSY with Retry-After: 1 is returned before routing/auth/body reads and the connection closes; no mutation has been admitted. BODY_TIMEOUT is HTTP 408; BODY_TOO_LARGE remains HTTP 413. Both close the connection. Slots release only after the handler and response have ended, retaining unfinished work after caller abort. Socket rejection occurs before HTTP. See DEPLOYMENT.md for allowed ranges, CORS/retry behavior and operational limits. Existing database BUSY errors refer to the separate eight-operation bound.

### Metadata version boundary

CURRENT_METADATA_VERSION is the single persisted-format constant (currently 26). The parser accepts historical versions 1–25 and the original unversioned envelope, normalizing older formats in memory without writing it during reads. Explicit 0, unknown versions and malformed envelopes are rejected. Historical envelopes cannot contain extensions introduced in later versions; the SQL and semantic development contracts below describe those additions. Resource/reference validation applies after normalization. Offline `metadata inspect` reports source version 0 for unversioned files; `metadata upgrade` authenticates credentials and writes a separate current-format directory under exclusive ownership. It preserves dashboard revision/signature semantics. See DEPLOYMENT.md for cutover, rollback and credential-verification limits. The backup archive's version is a separate envelope version and is not changed by this metadata normalization.

### Query diagnostics in 0.8.0

Each queue wait uses a monotonic deadline. The scheduler removes expired waits before checking queue capacity and before transferring execution slots. A request that reaches the deadline receives `429 QUERY_QUEUE_TIMEOUT`. Cancellation after reservation but before execution releases the slot once. The diagnostic list orders runs by the most recent registration or completion, without changing `receivedAt` or retaining extra entries.

Administrator run listings add a process-local `summary` with occupied and queued slots, terminal counts and rejection and cancellation categories. Other callers receive only their scoped runs. Cancelled records distinguish manual requests from HTTP disconnects. See [query diagnostics](QUERY_RUNTIME.md#find-out-who-stopped-a-request).

### Registered joins

DatasetInput optionally accepts `joins` (at most 3): `{type: "left" | "inner", schema, table, on: [{base, joined}], columns: [{field, as}]}`. Every joined relation uses the dataset's connection. ON contains 1–5 equality pairs from root physical columns to that join's physical columns; joins cannot reference earlier joins. Each joined relation projects 1–200 mappings, within the dataset's total 200 exposed fields. Root `columns` lists every exposed name, including each joined alias. Unmapped names resolve to physical root columns. Joined aliases must be unique and included in root columns. ON keys are catalog-validated dependencies, never implicitly exposed. All identifiers are quoted, and query values remain bound.

Example DatasetInput:

```json
{
  "name": "Orders by customer",
  "connectionId": "YOUR_CONNECTION_ID",
  "schema": "reporting",
  "table": "orders",
  "columns": ["tenant_id", "revenue", "customer_name"],
  "joins": [
    {
      "type": "left",
      "schema": "reporting",
      "table": "customers",
      "on": [
        { "base": "customer_id", "joined": "id" },
        { "base": "tenant_id", "joined": "tenant_id" }
      ],
      "columns": [{ "field": "name", "as": "customer_name" }]
    }
  ]
}
```

Inspect the actual catalog before selecting these names. Queries, saved charts, interactive controls and signed row policies refer to the exposed names such as customer_name. A query/embed request cannot override the join. Root restrictions remain ANDed with authored source expressions and viewer restrictions. If IDs repeat across tenants, include tenant equality in ON: a root policy does not fix an incorrect relationship. Repeated matches multiply rows and aggregates; the system does not infer uniqueness or deduplicate. LEFT unmatched fields are NULL, and a WHERE predicate on joined fields can remove unmatched rows. Cross-connection joins, arbitrary SQL ON expressions, chained joins and semantic cardinality enforcement are not implemented.

Built-in adapters declare `joins: true`; registered custom adapters must explicitly declare support (including previously unknown/null declarations). A directly injected legacy executor is trusted server code and remains responsible for honoring the entire dataset definition. Public registration/update preflights joined definitions before commit. Connection replacement refuses joined datasets when the new registered adapter lacks join support. Source name/access checks do not prove type compatibility or business-semantic equivalence.

Dataset checks for joined definitions include `relations: [{relation,schema,table,relationAvailable,missingColumns}]`, where root is index 0 and joins follow from 1. Here missingColumns names physical dependencies, including non-exposed keys. Top-level missingColumns names missing exposed fields, availableColumns contains available exposed aliases/types, relationAvailable requires all relations, and unregisteredColumns is empty for joined definitions. A missing key can therefore yield status drifted with no missing exposed columns. Single-table checks retain their original shape. Checking does not mutate metadata or test key uniqueness.

Changing join definitions through PUT preserves the dataset ID but revokes old sessions for dependent dashboards by advancing their revisions. Renaming alone preserves sessions. Incompatible or raced updates do not commit. Metadata version 2 validates joins on restart; offline upgrade normalizes legacy/version-1 single-table state into version 2 without changing encrypted credentials or dashboard revisions. Keep a pre-upgrade copy before accepting writes: older binaries cannot read version-2 metadata.

### Interactive series visibility

Explicit multi-series bar/line charts have native toggle buttons in their legend. Click or use keyboard Enter/Space to hide/show a series. Buttons expose aria-pressed, hidden labels have a strike-through, and colors/dash patterns remain tied to the original definition. The numeric axis and grouped bar spacing recompute from visible series. All-hidden charts keep the legend, explain the state and offer Show all series; hiding a series never deletes its definition.

Visibility is local renderer state. It does not issue a database request, change filters, alter signed row policies or modify saved dashboard metadata. Data details and CSV continue to include every returned field, with an explicit on-screen notice when any series is hidden. Hiding a series is not a way to withhold that data from an embed viewer.

Selections survive ordinary filter loads and same-definition credential renewal within the mounted dashboard. A different dashboard ID or changed chart definition resets visibility; a full remount/reload resets it. Failed/empty query states still follow normal renderer behavior. Filter state now switches synchronously with dashboard identity, avoiding the old initial reset-induced duplicate request and avoiding requests for a new dashboard with an earlier dashboard's filters. This does not guarantee deduplication across separate component mounts or development Strict Mode effect replays.

### Declarative dashboard layout

Every chart type accepts optional `layout: {span?: number, newRow?: boolean}`. `span` is an integer from 3 through 12, default 6, in a twelve-column grid. `newRow: true` starts that card at the beginning of a new row. Charts remain in array/DOM/keyboard order; gaps are not backfilled with later cards. Reorder the charts array to change reading order. There are no arbitrary CSS strings, absolute coordinates, overlapping cards or drag-and-drop editor.

Layout responds to the dashboard component's content width, including a narrow React host inside a wide page. Above 1100px the requested spans apply; from 751 through 1100px each card occupies at least six columns; at 750px or below every card occupies the full row. A browser without container queries falls back to full-width cards. Heights follow content and expanded details; rows accommodate their tallest card. Use `span: 3` for compact metric cards, `span: 8` plus `span: 4` for a primary/secondary comparison, and `span: 12` for a wide table. Small screens preserve all cards in reading order.

Layout is published by `schema dashboard`, validated by preflight/save and retained in metadata and scoped dashboard reads. Updating layout uses ordinary dashboard revision/conflict/session invalidation semantics; reissue embed sessions through the host after editing. Layout does not alter query outputs, connector capabilities or authorization. Existing definitions without layout retain two-column behavior on sufficiently wide containers. Older binaries that reject the new optional field cannot open dashboards using it; keep a backup when downgrading.

### Resuming CLI connection setup

`flashboard connect NAME` registers the connection, tests access and fetches its catalog. These are separate operations. Successful output remains `{connection,catalog}`. Once registration has returned a saved ID, a subsequent test/catalog failure exits 1 with no stdout and code `CONNECTION_SETUP_INCOMPLETE`. Details contain `{connectionId,saved:true,stage,cause,resume}`, where stage is test or catalog, cause contains the original API code and validated databaseFailure when available, and resume contains CLI argument arrays for `connections test ID` and `catalog ID`. Raw underlying messages/details and credentials are omitted.

Repair the existing source or its stored credentials, then resume those reads. Repeating connect creates another connection; there is no name-based deduplication, automatic retry or automatic deletion. A failure during registration retains its original error and cannot establish whether a response was lost after commit. Inspect current connections before repeating an uncertain mutation. This is a CLI orchestration diagnostic; individual connection API operations keep their original errors and semantics.

### Signing-key overlap

New embed tokens use TOKEN_SECRET exclusively. PREVIOUS_TOKEN_SECRETS optionally accepts up to two distinct verification-only keys with fixed expiresAt Unix-second deadlines, at most one hour ahead at startup. Each request excludes expired keys before verifying the unchanged token format. Token expiry, Origin, dashboard revision and row policy checks remain mandatory. Configuration is validated before metadata ownership; configuration errors omit supplied values. See DEPLOYMENT.md for restart-based cutover and immediate invalidation.

### CLI invocation validation

The CLI validates the complete argument shape before reading credentials or JSON inputs, sending HTTP requests or creating files. Help and validation use the same command definitions. Missing, empty or surplus arguments, unknown commands/actions and malformed dashboard `--if-revision VALUE` pairs return exit 1, empty stdout and JSON stderr with code `USAGE_ERROR`. When a known command has invalid arguments, details.usage provides its expected syntax without echoing supplied values. Previously ignored extra arguments are now errors; dashboard revision argument errors also use USAGE_ERROR consistently.

There is no generic `--dry-run` flag. Use `dashboard validate` for offline shape validation and `dashboard check` / `query validate` for server preflight; these do not perform mutations. A correctly shaped delete still performs the requested metadata deletion. `dataset` aliases `datasets`, and `dashboards` aliases `dashboard`, including offline validation. `-` still reads one JSON document from stdin; optional chart filters remain positional. To query a file literally named validate, use `./validate` because `query validate` names a subcommand. A filename supplied in a positional input slot is treated as a filename, not an implicit global option. Schema, page-number and server-side permission validation remain separate from command-shape validation.

### Extracted connector route discovery

For the local extracted executor, connector descriptors optionally include `upstream.routes: [{scheme, driver, implementation, extractionGaps}]`. Each route corresponds to a loadable installed SQLAlchemy scheme and the local implementation selected by the same routing function used to connect. A driver is not attributed to every implementation sharing its engine name. Both `connectors` and `connections connector ID` expose these descriptors; neither returns credentials.

`upstream.implementations` and the aggregate `extractionGaps` enumerate the copied engine family, including implementations without an installed selected route. Use the matching route's gaps when evaluating a particular scheme. This metadata is a startup snapshot of installed packages, not a source connectivity check, a per-operation capability guarantee or production certification. Existing verification remains `not-certified` and capabilities remain null. Optional fields preserve custom executor compatibility.

### Literal search in the extracted executor

The extracted executor supports bound, case-sensitive `contains` for PostgreSQL, SQLite, DuckDB and Trino using substring-position functions, not SQL LIKE. Wildcard characters are literal. Source expressions, conditional metrics, aggregate filters and signed restrictions share this compiler; mandatory policies remain ANDed with authored/viewer filters. NULL produces no match; the existing public schema requires a string without NUL. An empty API needle matches non-NULL strings; an empty UI filter disables that control.

For other extracted backends, execution rejects contains with `UNSUPPORTED_QUERY` before worker launch. Backend-independent query preflight validates shape/registered fields but does not establish this backend support; capabilities remain null. No additional database protocol adapter is introduced.

### Extracted connector setup errors

The isolated worker transports fixed `CONNECTOR_NOT_FOUND` and `DRIVER_UNAVAILABLE` codes for absent local connector source and unavailable dialect/DB-API imports respectively. The extracted executor maps these to HTTP 400 with the same code and fixed remediation text. Connection tests, catalogs and queries share the mapping. Raw import errors and connection strings never cross this diagnostic boundary; malformed URIs and other driver/database failures retain generic handling. These failures do not trigger dependency installation or automatic retries. Agent clients should inspect the installed route inventory and resume an existing saved connection after an operator repairs the Python environment.

### Extracted worker resource diagnostics

Known private transport failures map into the existing safe database-failure vocabulary: `TIMEOUT` → `timeout`, `CANCELLED` → `cancelled`, and `RESULT_TOO_LARGE` → `resource_limit`. API database operations retain `DATABASE_ERROR` with structured reason and `retryable: false`; raw worker/driver exceptions are not retained. This mapping adds no public cancellation endpoint and does not guarantee database-server cancellation after worker termination.

The response-size guard still runs after driver result materialization. It bounds transported output, not peak worker memory for a single large field. Tests exercise actual worker deadline termination and a real SQLite query exceeding the response bound, rather than only constructing error objects.

### Bounded response encoding

The private connector worker encodes normalized JSON into a byte-limited buffer. Strings and object keys are escaped in 1,024-character pieces; escaped bytes, punctuation and the version/result envelope all count toward the 16 MiB bound. A completed response is written only after encoding succeeds. On overflow the worker emits only the fixed `RESULT_TOO_LARGE` envelope, never a partial result followed by an error.

Encoding preserves the prior compact ASCII-escaped JSON representation, including Unicode and surrogate escapes, and rejects non-finite numbers. It avoids creating a complete oversized escaped-string copy before checking the limit. Driver result materialization and normalization still precede encoding and remain outside this allocation bound; this is not a whole-process memory limit.

### Binary results from extracted connectors

Binary DB-API values (`bytes`, `bytearray`, `memoryview`) serialize as standard padded Base64 strings. Empty binary values become an empty string; NULL remains null. This follows the existing native SQLite representation and avoids guessing a character encoding. Consumers use source catalog types when deciding to decode; no tagged binary object is added to QueryResult. CSV applies the existing string quoting and spreadsheet-formula neutralization; Base64 beginning with `+` receives a leading apostrophe. Use the JSON result for direct byte-for-byte Base64 decoding. Unknown driver objects and non-finite numbers still fail instead of being stringified. Large binary normalization is not covered by the encoder allocation bound.

### Optional client request deadline

createClient accepts timeoutMs, an optional integer from 1 to 300000 milliseconds. Omission preserves the existing transport-default behavior. Invalid values throw ApiError with status 0 and INVALID_CLIENT_OPTIONS before requests. Each request receives a new AbortSignal deadline covering fetch and response JSON consumption. A deadline abort returns status 0 and REQUEST_TIMEOUT without request values or raw transport errors. Custom fetch implementations must honor the supplied signal; no preemptive cancellation of arbitrary user transport code is promised.

There is no automatic retry. Aborting HTTP waiting does not establish that server-side work was cancelled or that a metadata write did not commit. Inspect saved resources before retrying mutations. NETWORK_ERROR and INVALID_RESPONSE remain distinct for non-deadline transport and JSON failures. The CLI exposes the same optional per-request deadline through FLASHBOARD_TIMEOUT_MS (decimal digits, 1–300000). Invalid CLI values return USAGE_ERROR before network access; offline commands bypass the setting. It does not change server query budgets or the generated host's existing ten-second session-request deadline.

### CLI input size

JSON files and standard input are streamed with a 1 MiB UTF-8 byte limit per document. INPUT_TOO_LARGE stops reading before JSON parsing or API submission; diagnostics do not echo input or paths. Files and stdin have the same bound. Exactly 1 MiB reaches normal JSON/schema validation. Missing/unreadable inputs remain INPUT_ERROR and malformed JSON remains INVALID_JSON. This bounds the CLI reader, not arbitrary upstream producer processes; the API independently checks its serialized request-body size.

### Iframe commands in 0.3.0

A server-signed `controlOrigin` authorizes one exact HTTP(S) parent. The iframe validates it against the supplied parent, then verifies the sender window, origin, protocol, channel, dashboard, version and unique request ID on every v2 command. Each session receives a fresh channel. Requests are bounded to 64 outstanding in the client and 4096 accepted per channel by the renderer. Renew before exhausting a channel. Readiness and acknowledgements are independent of v1 dashboard and query completion notices.

The browser entry `@flash_board/client/embed` and CLI starter ship the same standalone module. The controller exposes `ready()`, `on()`, `refresh()`, `navigate()`, `clear()` and `destroy()`. The handshake deadline is five seconds from the first wait. An earlier renderer retains v1 notifications and returns `UNSUPPORTED_PROTOCOL` to the waiting client. Acknowledgement timeout is five seconds. A timeout is inconclusive and commands are never replayed automatically. Navigation cancels outstanding requests with `SESSION_REPLACED`. Destruction removes listeners and the frame source and rejects requests with `DESTROYED`.

### Host selections in 0.3.0

The optional signed `theme.controls` setting accepts `"collapsed"` or `"expanded"` (default). It only changes the initial layout of permitted controls. Unknown theme keys fail validation in 0.3.0. The signed [visual settings](EMBEDDING.md#match-the-host-theme) leave the authorized chart set and query parameters unchanged.

The v2 controller accepts a versioned patch `{version: 1, filters?, dates?, drills?}`. Filters use declared logical field names and typed values. Dates use saved control IDs and date or comparison selections. Drills use chart IDs and chart drill inputs. A changed filter clears only affected drill paths unless a replacement path is part of that patch. Unknown keys, undeclared fields, type mismatches and invalid path shapes reject with `INVALID_STATE` and a field path before committing. The server remains authoritative for data-dependent bucket membership and its reporting clock. Host commands share the renderer history. Duplicate state creates no history entry, event or query.

`stateControls` and `statePaths` restrict the state returned by `getState()` and `stateChanged`. No selection values are included in v1 messages. A controller may write only through the controls enabled by the signed grant. Use [application filters](EMBEDDING.md#drive-a-comparison-from-your-application) for a complete example.

### Order actions and bookmarks in 0.3.1

When both policies permit details and `openOrder`, an authorized chart can advertise `actions: ["openOrder"]` at v2 readiness. An action uses the same channel and increasing sequence as state notifications. The public listener receives only `{name: "openOrder", payload: {orderId: string}}`. The ID is a positive decimal string of up to 19 digits with no leading zero. Reject unregistered names and fields outside the projected source or detail columns at authoring time. The signed host must authorize each destination independently. See [order navigation](EMBEDDING.md#open-an-order-from-a-dashboard-row).

For [private bookmarks](EMBEDDING.md#return-to-the-same-view-after-closing-an-order), `getBookmark()` returns `{version: 1, dashboardId, fingerprint, state}` when the server exposes a complete interaction scope. Otherwise it rejects with `BOOKMARK_UNAVAILABLE`. The fingerprint covers the visible chart queries, filters, paths and interaction grants. It does not authorize access. Never trust it as proof of identity.

Pass the saved record at creation or as the second argument of `navigate(session.url, bookmark)`. The fragment carries a restore flag. The actual selection travels once over the origin-bound channel after `requestBookmark`. The renderer validates the signed origin, record shape, dashboard, interaction fingerprint and complete selection before mounting charts. Incompatible records reject readiness with `BOOKMARK_INVALID` and a field such as `bookmark.permissions` or `bookmark.fingerprint`. Use matching builds. An old renderer cannot enforce this pre-query check.

### Single-chart hooks in 0.3.2

[Single-chart React components](EMBEDDING.md#put-one-chart-in-a-react-page) read authorized dashboard metadata and reuse the existing chart query endpoint. A component selection never reduces dashboard permissions. Use a viewer-scoped client for `useChart` and `useExplanation`.

### Viewer analytics queries in 0.3.3

`POST /api/dashboards/:id/analytics/catalog` accepts an empty JSON object. `POST /api/dashboards/:id/analytics/query` accepts `viewId`, nonempty `metrics` and optional `dimensions`, `filters`, `grain`, `range`, `baseline`, `orderBy`, `limit` and `explain`. Both routes require a viewer session with an explicit `permissions.analytics` grant inside the dashboard's declared ceiling. The model must be used by that dashboard. SQL text, dataset IDs, parameters, identity, raw rows and relationships are not accepted as input.

Only selected outputs can be sorted. Time grouping uses the view calendar and a permitted grain. Date filtering requires the calendar field in the filter allowlist. Comparison additionally requires a baseline, range and the comparison permission. The optional `definition` contains the dataset ID, selected public metric descriptors, operations and authorized direct dependencies. It omits raw source fields and private metric dependencies.

This grant is independent of fixed chart filters. The view policy and session restrictions apply on every execution. Quotas, cancellation, revocation, audit and result budgets reuse the existing runtime. See the [custom chart guide](EMBEDDING.md#use-your-own-chart-library).

### Iframe notifications

The generated host uses embed-events.mjs `observeEmbed({frame,onEvent})`. Call navigate(session.url) on each backend-issued session; it appends parentOrigin and a fresh random channel to the token fragment, then updates the same iframe. The renderer consumes and clears the entire fragment. Legacy URLs without these fields still render normally with notifications disabled. Use HTTPS in deployment (or localhost for development); the host uses browser crypto.randomUUID.

Messages use `{protocol:"flashboard.embed",version:1,channel,dashboardId,sequence,kind,status}`. kind dashboard reports loading/loaded/error for definition authorization. kind chart reports loading/success/error and includes chartId/requestId. Query completion is not paint completion or a claim that all charts succeeded. Filtering, paging, retry and credential renewal start new chart requests. Replaced/unmounted requests have no terminal notification. IDs identify authored resources and must not contain secrets.

The renderer posts only to the exact validated parentOrigin, never wildcard, and only to window.parent. Version 1 carries notifications only. Commands require the signed v2 control channel. The generated receiver requires event.source === frame.contentWindow, the exact renderer origin, matching version/channel/dashboard and strictly increasing safe-integer sequence. It rejects unknown states and malformed chart IDs/request IDs, and selects only documented fields for onEvent. No token, raw error, row count, result row, query or filter value is transmitted. Notifications are observational, not authentication or permission evidence.

Every navigate rotates the channel and resets sequence validation. Old-session and duplicate messages are ignored. clear() invalidates the channel and removes iframe src on logout/permission loss. stop() removes the listener and permanently disables navigation; call it on teardown, and also clear the iframe when changing identity. The standard host displays query progress separately from session issuance status. It does not renew automatically in response to query errors, avoiding permission bypass and retry loops. Session scheduling remains owned by session.mjs and the authenticated backend.

The receiver drops messages before a channel is installed; register it before setting the iframe URL. There is no message persistence/replay or delivery guarantee, and the protocol is not an audit stream. A blocked/old renderer may produce no notifications; absence is not success. Remounting starts a new observer/session. Reuse the generated module in existing applications without replacing exact origins by wildcard checks.

Iframe channel changes also revalidate the dashboard and restart chart queries when the backend returns an identical token (for example, two signatures issued within the same second). React EmbeddedDashboard exposes optional refreshKey for this purpose. It changes the request generation, not the authorization policy, and preserves same-dashboard interaction state.

### SQL authoring development increment

`POST /api/sql/validate` and `POST /api/sql/preview` accept the discoverable `sqlValidate` and `sqlPreview` schemas. The former checks structure without database execution; the latter executes a bounded author-only query with separate user and identity-simulation values. Service access requires `datasets:write`, plus `queries:execute` for preview, and the matching connection scope. Embeds cannot call these endpoints. Dataset create/update accepts either a physical table definition or `{name,connectionId,columns,sql,validation?}`; validation values are transient. Persisted SQL datasets include selected driver-reported field descriptors, with unknown types/nullability marked null. Author previews request an internal `describe` statement option; viewers cannot request it. SQL source checks expose `fields` and `changedFields`; incompatible changes to types/nullability referenced by saved charts return `SQL_FIELD_CONTRACT_CHANGED`. Connection replacement also validates the saved field contract. Charts contain only user parameters; `identity` is rejected in saved queries. `queryExecution` adds author-only simulation identity; `embed` carries backend-authorized identity keyed by dataset ID. Chart query/export accepts declared user parameter overrides and rejects identity overrides. `connectionUpdate` accepts transient per-dataset `sqlValidation` contexts for revalidating SQL on replacement credentials before committing. Schema discovery publishes these separate contracts. See [SQL authoring](SQL_AUTHORING.md) for the full input, output, runtime and error contract.

### Semantic views development increment

`POST /api/semantic-views/:id/check` accepts the `semanticCheck` schema (`{values?, identity?}`), executes author-only grain checks with `datasets:read` plus `queries:execute`, and enforces the source connection scope. It applies view conditions and SQL parameters through the existing aggregate executor. The result includes status valid/invalid/empty, exact string sourceRows/nullKeyRows, duplicateKeyFound, asset versions, checkedAt, and parameter names without values. It returns no duplicate-key samples. Checks are separate reads, not a shared database snapshot; results are not persisted or used as runtime join/authorization certificates. View/dataset/connection changes and revocation during the request reject its result. Structured query dimensions support up to 30 fields, matching the full declared grain width. Existing query timeouts, concurrency, result limits and audit apply.

Semantic QueryResult may include `formats: { [selectedMetricId]: {style: "number" | "currency" | "percent", currency?, precision?} }`. Rows remain raw. Only selected metrics' display annotations are emitted, never intermediate formulas or model policies. Renderers use browser locale, preserve exact decimal-string input where supported, and treat percent input as a fraction. KPI, table, tooltip and accessible point labels share this format; mixed-format series keep an unformatted shared axis with a notice. CSV ignores display metadata. A format-only view edit still advances revisions and invalidates old sessions.

Structured queries additionally accept `calculations: [{as, op, left, right, scale?}]` with at most 40 entries. `op` is add/subtract/multiply/divide. Operands are `{metric: alias}` or `{value: finiteNumber}` bounded to ±1e12. References must be base metrics, ratios or earlier calculations; aliases must be unique, and base aggregates are required. Each calculation runs in a new SQL projection before aggregate filtering, ordering and pagination. NULL propagates; division uses approximate numeric promotion and NULLIF-zero protection. A declared custom adapter must opt into `calculatedMetrics`. The extracted connector executor uses SQLAlchemy expressions for the same contract. Semantic calculations are ordered automatically from their dependency graph and can compose with ratios; raw structured calculations must be ordered by the author.

`semanticView` schema describes a dataset-backed business view with explicit grain, dimensions, fixed conditions and aggregate/ratio metrics. `/api/semantic-views` CRUD, search, usage and the `semanticView` asset version reuse transactional metadata and audit. Read/model operations use dataset scopes and connection boundaries. A persisted chart query can contain `semantic: {viewId, metrics}` instead of inline metrics/ratios. The server resolves references through the shared schema package into the existing query compiler, preserving signed row/identity restrictions and projecting only requested metrics. Fixed semantic conditions are ANDed with authored filters; dashboard controls must be filterable semantic dimensions.

Metadata version 9 accepts older 0–8 state without silently accepting semantic extensions in an older envelope. View edits validate dependent dashboards and advance their revisions; old sessions cannot keep using an edited definition. Dataset/view deletion is dependency-protected. See [semantic views](SEMANTIC_VIEWS.md) for composition/rollup limits, migration and actual verification scope.

`GET /api/metrics` uses `metricSearch` options: search up to 200 characters, optional viewId, limit 1–100 (default 50), offset 0–1,000,000. Results contain compact items and nextOffset, sorted by view ID then metric ID; pagination is over current visible metadata, not a snapshot. `GET /api/semantic-views/:viewId/metrics/:metricId` returns the metric definition, view/dataset revisions, declared source fields, business conditions, direct/transitive dependencies, transitive dependents, and direct/indirect dashboard usages. Both require datasets:read and enforce connection visibility; usages exclude mixed-connection dashboards outside that scope. No database execution occurs and embed viewers cannot access these routes. Metric IDs and revisions belong to their containing view. Declared-field lineage does not imply SQL physical lineage, data freshness, or inclusion of runtime authorization predicates. SDK listMetrics/getMetric and CLI metrics list/get share this contract.

Optional `relationships` contain stable IDs within a view, `targetViewId`, cardinality and source/target dimension key pairs. Both views must share a registered connection; declared key types must match, and each declared one side must include its complete grain. Create/update, dataset connection changes and metadata loading validate the same graph. Usage includes incoming `{viewId, relationshipId}` references. Incompatible incoming references block changes and deletion. These are metadata declarations: they do not add joins to queries, prove physical uniqueness or grant access to the target's data.

Weekly time dimensions optionally accept `weekStart` (ISO weekday 1–7, default Monday); other grains reject this field. Semantic weekly queries inherit `time.weekStart` and reject an explicit conflict. Native PostgreSQL/DuckDB/SQLite advertise `configurableWeekStart`; SQLite is UTC-only. Extracted PostgreSQL/DuckDB use SQLAlchemy calendar interval expressions. Other routes reject custom starts. Calculations shift/truncate local calendar timestamps before conversion to instants, preserving DST-length weeks. Metadata v9 forbids older envelopes from containing this field. See [reporting calendars](REPORTING_TIMEZONES.md).

Query `timeRange` declares `{field,type,timezone?,weekStart?,range}`. Type is date or timestamp; range is `{kind:"absolute",start,end}` with increasing ISO dates and an exclusive end, or `{kind:"relative",unit,count}` for complete previous day/week/month/quarter/year periods. Service time resolves each execution once; semantic ranges inherit the declared filterable time field and calendar. Native PostgreSQL/DuckDB/SQLite advertise `dateRanges`; extracted PostgreSQL/DuckDB receive trusted resolved bounds and reuse SQLAlchemy typed predicates. Other routes reject the operation. Ranges AND with other restrictions before aggregation. QueryResult exposes resolved `timeRange` bounds; renderer displays the dates while CSV retains raw scoped rows. Viewer chart input cannot replace the saved range. Metadata v10 introduced saved ranges; v11 introduced additional ranges and dashboard controls; v12 also validates current/rolling/instant specifications, rejecting them in older envelopes. See [date ranges](TIME_RANGES.md) for precision, source-type, snapshot and timezone rules.

### Interactive date controls

Dashboard `dateFilters` declares up to five controls with stable IDs, labels, chart/field/type targets, optional defaults and presets. Chart query input accepts only a map of control IDs to date range specifications or null; targets and calendar settings come from the saved definition. Unknown control IDs return `INVALID_DATE_FILTER`. Omitted keys use defaults; null clears only that control. Bindings are checked during save, metadata loading and dependency changes, even when no default is active.

The shared binding helper appends selections to `query.timeRanges`, with at most ten total ranges including `timeRange`. Execution resolves relative ranges against one clock reading and ANDs all ranges with fixed, semantic and signed restrictions. Responses expose actual `timeRange`/`timeRanges` bounds. A viewer cannot replace fixed ranges or supply arbitrary fields. Supported backends are the same as the date-range contract.

React `onDateFilterChange(values)` reports the effective selection map. Draft edits do not query until Apply; Reset restores defaults. Changed selections invalidate affected query results and pagination; unmapped charts do not re-query. Same-dashboard renewal preserves applied dates. The iframe observer emits only `{kind:"calendar",status:"changed",activeCount}` plus the standard envelope; activeCount is an integer from zero to five. No date values are transferred. Selection notifications do not acknowledge successful queries. The generated host displays the count independently of chart completion. See [date controls](DATE_CONTROLS.md) for executable authoring, CLI, SDK and lifecycle examples.

Current range `{kind:"current",unit}` selects the business calendar period through the service cutoff for timestamps, or through today's whole date for date columns. Rolling range `{kind:"rolling",unit:"hour",count}` selects 1–8784 elapsed hours, independent of DST. Exact `{kind:"instant",start,end}` uses ordered UTC timestamps with up to millisecond precision; equal bounds are valid and empty. Rolling/instant require timestamp targets, including authored control defaults/presets. All ranges share one query clock reading and freeze before compilation. `rangeKind` in response bounds distinguishes requested semantics; current/rolling/instant timestamp bounds display local date, time and offset. Renewal or a new export re-evaluates dynamic cutoffs, retaining the selection rather than pinning the old cutoff. The public API accepts no clock override. See [current and rolling periods](TIME_RANGES.md#include-the-current-period).

### Period comparisons

Query `comparison` contains a `range` using the existing time-range schema and `baseline`, either `previous_period`, `previous_year`, or an explicit range specification. It requires aggregate or semantic metrics. With exactly one matching `timeDimensions` entry, explicitly set `comparison.timeAlignment: "position"` to pair calendar buckets; omitting that opt-in rejects time-series comparison. For each selected numeric alias, output adds `__previous`, `__change` and `__change_rate`; generated aliases must be unique and fit the 128-character field limit. Change rate is `(current - previous) / abs(previous)`, with NULL for zero/NULL baselines. Result `comparison` reports exact current/previous bounds, mode, alignment, clamping and output mapping. Both periods obey all original authorization and fixed/interactive filters. Viewer query input cannot override comparison definitions. Metadata v13 persists ordinary comparisons; v14 adds positional series. Series adds a nullable `${timeAlias}__previous` date column and `comparison.series` describing the two date fields, alignment and grain. Each period is limited to 1,000 buckets before database execution; ordinary result and permission limits still apply.

### Calendar filling

Query `timeSeries: {fill:"calendar"}` requires aggregate/semantic metrics, exactly one time dimension and a matching explicit `timeRange`, or a comparison with positional alignment. It fills the authored calendar, preserving all fixed/interactive/signed source restrictions. Group domains come only from authorized rows within the effective windows. With no source records, an ungrouped query still emits dates; a grouped query emits no invented groups. Output adds boolean `${timeAlias}__missing` and, for comparisons, `${timeAlias}__previous_missing`; flags indicate no source records, independently of individual metric conditions. COUNT remains zero, SUM/AVG remains NULL. Generated aliases support ordinary aggregate filtering and ordering. QueryResult `timeSeries` identifies fill, grain, field, missingField and optional previousMissingField. The 1,000-bucket planning bound is separate from row/paging/byte limits. Metadata v15 rejects timeSeries in older envelopes. See [calendar filling](CALENDAR_FILL.md) for examples, tested engines and the fixed-grid behavior of viewer date filters.

### Window metrics

Query `windowMetrics` accepts 1–10 entries: `{op:"running_sum",field,as}` or `{op:"moving_average",field,as,periods,minPeriods?}`. It requires calendar fill, one time dimension and a bounded authored window. Inputs reference selected metric IDs/aliases, never other windows. Running sums require SUM/COUNT; moving averages accept numeric metrics and count 1–1000 calendar buckets, ignoring NULL observations. minPeriods defaults to 1 and must fit the frame. Each dimension group has its own chronological window, calculated after authorized source aggregation and before aggregate result filters/order/paging. Comparisons calculate both sides independently, then derive window differences/rates; unmatched calendar sides stay NULL. Response windowMetrics repeats the saved specifications; semantic display formats carry to the outputs. Metadata v16 rejects this field in earlier envelopes. See [window metric semantics and examples](WINDOW_METRICS.md).

### Comparison controls

A dashboard date control may declare `comparison: {baseline}` and must then supply defaultRange. Its targets must reference existing compared charts on the same time field/type, with matching explicit calendars, and no chart may have two comparison controls. For such a control, dateFilters values are `{kind:"comparison",range,baseline}`; null and ordinary range values are rejected. Omitted keys use declared defaults. Only current/baseline boundaries change; fixed timeRange/timeRanges, filters, semantic constraints, SQL identity and signed row restrictions remain ANDs. Unmapped charts do not re-query; invalid control/type selections return INVALID_DATE_FILTER. Existing onDateFilterChange callbacks carry the tagged object, while iframe calendar events retain only the active count. Metadata v17 gates control declarations. See [comparison controls](COMPARISON_CONTROLS.md) for CLI/SDK authoring, default/reset semantics and browser acceptance.

### Dimension mappings

Dashboard filters optionally declare `targets: [{chartId,field}]` (1–20). The root field is the unique logical control key; omitted targets retain same-field/all-chart behavior. The shared binding resolver validates target dataset fields and semantic filterability at save, dependency changes and metadata load. Chart requests map only viewer filters, then AND original signed row filters separately. Unknown logical keys return INVALID_FILTER; known selections without a target are ignored for that chart. Mapping does not translate values or grant source access. Metadata v18 rejects targets in older envelopes.

The renderer sends only applicable logical selections, keeps unaffected chart requests stable, and reverse-maps category clicks to one eq/contains control. Numeric range controls are input-only; metrics/time buckets/NULL are not category selections. React onFilterChange returns logical keys. Same-definition renewal preserves selection; changed controls/dashboard reset it, and late results are discarded. Version 1 events contain no filter values. A signed v2 grant can expose selected controls. See [dimension filter tutorial](DIMENSION_FILTERS.md).

### Viewer selection history

The React renderer keeps one bounded in-memory history of applied dimension strings and date/comparison overrides. The initial snapshot and 50 recent changes are retained. Focused input edits coalesce; date drafts are excluded. Undo/redo/direct return restore both types atomically; a new edit discards redo, and Reset all is itself undoable. Existing per-chart serialized query inputs avoid re-querying unaffected charts and preserve late-response rejection. Credentials, results and fixed/signed policies are never history data.

Same dashboard/control-definition renewal preserves history; changing either control definition or dashboard resets it. History adds no URL/browser storage persistence or separate endpoint; saved drill definitions use metadata v19. Existing React callbacks carry effective restored selections; iframe notifications retain their existing privacy contract. Dynamic date specifications re-resolve against the current service time, not a saved historical result. See [selection history](FILTER_HISTORY.md).

### Declared category drill and source rows

Compared charts keep both windows for grouped steps. Time selections reference exact bucket keys on the current side unless the zero-based index occurs in `previousBuckets`. For `details: true`, `period` selects `current` (default for paired windows) or `previous`. A single available bucket produces `onlyPeriod`. A request for its absent partner fails with `INVALID_DRILL`. The same options apply to chart CSV.

Charts may declare `drilldown: {dimensions, details?: {columns, orderBy, limit?}}`. The query endpoint accepts optional `drill: {values, details?, period?, previousBuckets?}` plus ordinary filters/dateFilters/parameters/page. Values follow saved fields; no viewer-selected field names are accepted. The server validates every future grouping and detail column, retains fixed and signed conditions, resolves semantic view conditions before replacing aggregates with the allowed detail projection, and keeps original view concurrency checks. Source rows reflect chart source conditions, not individual metric conditions.

Source details use ordinary bounded execution, paging and CSV; semantic details require row-grain views. The v19 metadata gate covers saved drill definitions. Category paths join the renderer history, and `onDrillChange` reports effective paths; chart query/drill definition changes reset history. Version 1 notifications omit path values. The v2 state API requires an explicit statePaths grant to share drill positions. See [drill contract and tutorial](DRILLDOWN.md) for limits and unsupported combinations.

Time drill adds `drilldown.time: {type, grains}` to a single time-axis chart. The root grain plus finer declared grains precede category dimensions; selections use exact returned bucket values. The service resolves calendar intervals with the existing Temporal dependency and intersects them with fixed/control ranges and signed policies. DATE paths require UTC and exclude hours. Repeated and partial DST hours retain their source interval. Source/query/renderer contracts are unchanged apart from the declaration and an 11-value path bound. Metadata v20 rejects time definitions in older envelopes. See [time trend exploration](DRILLDOWN.md#start-with-a-time-trend).

### Chart explanations

`showExplanation: true` is an author opt-in saved on a chart (metadata v21). A publishing service credential also requires `datasets:read` alongside its dashboard write scope and connection access. `chartQueryInputSchema` accepts `explain?: boolean`; only both flags together produce `QueryResult.explanation`. The projection is built from executed source/view snapshots and the selected metric graph, with the existing audit request ID, service timestamps/duration, caller dimension/drill selections and bounded pagination. It travels with the authorized result, not through a second query.

Dataset/model names, versions, selected metric labels/descriptions, registered aggregation field aliases and direct dependencies are public after opt-in. Unselected metrics, SQL text, source schema/table/connection properties, credentials, identity parameters and private fixed/signed condition values are excluded. `selection.fixedConditions` describes known structured chart/view conditions; SQL conditions are opaque. `execution.dataUpdatedAt` is always null until an authoritative freshness provider exists. Metadata updatedAt and query completion are never source freshness. Source rows omit aggregate metrics. CSV remains rows/columns only. See [result explanations](EXPLAINING_RESULTS.md).

In 0.8.0, `explanation.lineage` adds versioned nodes and directed output-to-input edges. `explanation.execution.replay` reports `available`, `unavailable` or `exact`. To verify, submit the original chart POST with `explain: true` and the original server request UUID in `replayOf`. Authorization, origin, row policies and normal query limits still apply. Only a matching, re-executed result can return `exact`. A missing reference returns 404. A mismatched selection, definition, snapshot or result returns 409. Expired or revoked credentials are denied.

Use `GET /api/query/traces/{requestId}`, `client.getChartTrace(requestId)` or `flashboard query trace REQUEST_ID` from a trusted author environment. A service identity needs `queries:execute`, `datasets:read`, `dashboards:read` and `releases:read` plus access to the connection. Recent successful opt-in queries can return the saved model and dashboard versions, release identity, structural template and timing. Private previews are excluded. References are process-local. [Retention and replay rules](EXPLAINING_RESULTS.md#inspect-a-single-data-point).

### MCP tool transport

`flashboard mcp` serves stdio only. Successful tools return `{result}` as structured content and JSON text; service failures preserve their `{error}` envelope with `isError: true`. Outer argument/protocol rejection uses the upstream SDK error contract. All resource updates require `expectedVersion`; ordinary command/HTTP interfaces are unchanged. Session and CSV tools reserve exclusive private output files before remote execution; they do not return bearer material. No new author/viewer privileges are introduced. See [MCP contract and limits](MCP.md).

### Runtime grain enforcement

`semanticView.grain.enforce?: boolean` defaults to existing unchecked-query behavior when omitted. True requires a native PostgreSQL/DuckDB/SQLite statement adapter; preflight and execution reject unsupported engines with `SEMANTIC_GUARD_UNSUPPORTED`. Guarded queries, scoped charts, source details and CSV fail with `SEMANTIC_GRAIN_VIOLATION` for duplicate/NULL grain keys. Guards run in the same statement as the actual query and cannot be bypassed through empty results or pagination; no internal guard fields are exposed. The checked domain is the fixed view/source context plus server-supplied filters, independent of ordinary authored chart filters/date windows. `SemanticGrainCheck.consistency` is now `single-statement | separate-read-queries`; only the supported native adapters use the first value. Metadata v22 rejects down-labelled enforcement fields. See [semantic views](SEMANTIC_VIEWS.md#reject-incorrect-grain-during-execution).

Semantic lookup queries declare `semantic.relatedDimensions: [{relationshipId, field, as}]`. Supported native PostgreSQL/DuckDB/SQLite paths report `semanticLookups`; the shared planner permits explicit one-hop LEFT lookups and forces same-statement grain enforcement. Selected targets participate in persistence validation, dependency updates, session invalidation and in-flight definition checks. `explanation.source.related` exposes selected source revisions/aliases only. See [related dimensions](SEMANTIC_VIEWS.md#group-an-existing-metric-by-a-related-dimension) for source constraints and semantics.

## Asset history and conditional restore

Author-only history endpoints return bounded definition snapshots, list metadata and RFC 6902 differences. Restore uses existing resource PUT with mandatory numeric If-Match through the SDK/CLI; it advances the asset version instead of rewinding it. Current dependency and connection checks apply. See [asset history](ASSET_HISTORY.md) for authorization, limits, SQL validation and unavailable/deleted-version behavior. This is not a multi-asset publication transaction.

## Drafts and coordinated releases

[Publication workflow](RELEASE_WORKFLOW.md) defines draft/version CAS, detached author queries and signed iframe previews, source and dependency validation, atomic publication and full-component rollback. All interfaces share the server implementation. Release scopes do not implicitly grant direct resource writes; draft-only authors can be restricted from live editing. SQL validation contexts are request-only. `POST /api/drafts/:id/embed` accepts `draftEmbed` and returns a scoped embed session plus `draftId`, `draftVersion` and `published: false`. Its dashboard read includes `preview: {draftId,draftVersion}`. The preview is process-local, bound to a single dashboard and valid for at most 300 seconds. Both metadata backends commit definitions, revisions, history, release records and audit together.

FlashBoard 0.8.0 adds [server-enforced verification](RELEASE_WORKFLOW.md#require-independent-verification-on-the-server) and chart-level semantic metric impact. Direct asset and connection writes are blocked in a protected environment. Decisions are process-local, scoped to the draft and its six binding values and rechecked inside the existing atomic transaction. Rollback retains the complete release graph checks. Default deployments keep their original API.

## Query runtime and identity quotas

[Runtime diagnostics](QUERY_RUNTIME.md) defines process-local records, request IDs, phase timings, own-run read/cancel endpoints and a signed embed quotaKey. Metadata version is unchanged: these records/quotas are bounded memory state, not persisted definitions. The server rechecks identity after queue admission and before returning database results. Cancellation cannot release admission before adapter settlement. Errors expose a safe code and request ID, never original driver messages. `execution` on query results and `serverRequestId` on chart notifications are additive; the existing renderer notification requestId retains its pairing semantics.

Session lifecycle: `EmbedInput.accessKey?` is a trusted opaque login grouping key, distinct from `quotaKey`. New issuance returns `sessionId`; `POST /api/dashboards/:id/embed/sessions/revoke` accepts exactly `{sessionId: UUID}` or `{accessKey: string}` and returns `{dashboardId, revoked: number}`. Requires `embeds:write` and dashboard connection visibility; embed viewers cannot revoke. New signed sessions require a live metadata registry entry and live issuer, checked at request authorization and before/after driver execution. Maximum 10,000 active records; expiry, parent credential revocation and dashboard revision invalidate records. [Lifecycle and recovery contract](EMBEDDING.md#end-access-immediately).

### Extracted SQL execution (0.2.2)

The private worker accepts a `statement` operation only from the trusted server execution path. Its generated schema carries literal SQL segments, separate scalar values, a 1–1000 row limit and an author-only description flag. The server supplies SQLGlot-validated source SQL and compiled authorization/structured-query fragments; HTTP and embed APIs never accept this internal representation. Parameter boundaries survive composition and are translated to DBAPI bindings without searching SQL for placeholders. PostgreSQL percent escaping applies only to literal segments.

Supported installed routes are PostgreSQL/psycopg2, SQLite/pysqlite and DuckDB. The connection descriptor advertises `sql`; the broad extracted `capabilities` object remains unknown. Existing same-statement grain checks/guards use this path. PostgreSQL transactions are read-only, SQLite enables query_only, and DuckDB opens the file read-only. Parent process time, cancellation and byte budgets still apply; source-side grants remain required. Field descriptions preserve unknown types/nullability rather than infer from rows; PostgreSQL exposes base type names without general typmods and SQLite exposes unknown types. Fixed source-changed, invalid-query and permission categories never include driver messages or parameter values. Other driver failures retain generic handling.

This capability is included in 0.2.2 extracted images; 0.2.0 extracted images do not support it. No public endpoint, metadata migration, new dependency or runtime service is added.

## Private project previews in 0.4.0

The SDK method `createProjectPreview(draftId, {dashboardId, expectedVersion, validation?})` posts to `/api/drafts/:id/project-preview`. It returns a short-lived draft session. The request schema rejects inline viewer policies. The server matches the service credential and dashboard to an explicit test-only rule in `FLASHBOARD_PROJECT_PREVIEW`. Empty rules deny all access. Draft checks, author queries, preview and publish reject new unreviewed dependencies. See [review and promotion](RELEASE_WORKFLOW.md#preview-and-promote-a-git-change) for the CLI contract and private file handling.

When a project preview rule specifies one equality on its tenant field, a viewer dashboard read includes `preview.tenantScope`. Its opaque `dimension` compares the field and value type. Its `member` compares the configured tenant value. Both are scoped to the dashboard, draft and version. They are independent of the issuing credential and omitted from ordinary draft embeds and published dashboards. They support the [isolation check](ANALYTICS_TESTS.md#prove-two-tenants-see-their-own-numbers) only. Never use them for authorization or persist them as identity keys.

### Project acceptance in 0.8.0

`flashboard test [directory]`, MCP `flashboard_test({})` and project `apply` share [the business checks](ANALYTICS_TESTS.md). Cases are part of the reviewed file set. The private operator context is external. The runner queries existing viewer endpoints without forwarding the author credential. It reports `{exitCode,passed,failures}` plus a `summary` on failure, with 2 (unavailable) taking precedence over 1 (assertion failed). Only 0 permits a new project publication, with at least one check bound to the reviewed draft ID and version. Reconciling an already committed operation and rolling back do not require the old preview. This is a CLI workflow rule. The direct draft publication API still authorizes by publisher scope and revision.

## 0.3.2 · Embed one chart in a React page

For one saved chart, use `MetricCard`, `Chart` or `DataTable`. Import `@flash_board/react/styles.css`. Sign the exact app origin on the backend. Refresh the token and remount on login change. Check the first mount makes one chart query at both widths. Never use chart selection to restrict access.

## 0.3.3 · Use your own charts with governed metrics

Read `analyticsCatalog` before using `queryAnalytics`. Restrict the signed view, metrics, dimensions, filters and time grains. Verify totals against the saved chart and deny an out-of-scope field. Reuse results across renderers. A fixed chart filter does not constrain new groupings.

## 0.4.0 · Review and deploy analytics from Git

Use `pull` in a clean directory, `validate` offline and `plan` against the mapped environment. Check both changed and affected assets. Keep the preview URL private. Require review before applying. Stop on drift and re-plan without overwriting local changes. Verify the published and restored totals.

## Cancel pending metadata reads in 0.8.1

Both `getDashboard(id, { signal })` and `analyticsCatalog(id, { signal })` accept an optional AbortSignal. Cancellation produces `REQUEST_CANCELLED`. The wire format and scope checks are unchanged. On identity change, discard prior results immediately, even if a cancelled request has already reached the service.

## Read-only browser entry points in 0.8.0

Install matching 0.8.0 packages. The package roots remain supported.

- Use `createViewerClient` from `@flash_board/client/viewer` with a short-lived viewer token. It exposes `getDashboard`, `queryChart`, `exportChart`, `analyticsCatalog` and `queryAnalytics`. Authorization stays on the server. Both clients reject malformed tabular response envelopes with `INVALID_RESPONSE`.
- Import `useChart`, `useExplanation`, `useMetric` or `useAnalyticsQuery` from `@flash_board/react/hooks`. Keep the client stable for a session. Clear results and replace the client when the viewer changes.
- Use [the lightweight Chart](../tests/g13/saved.jsx) from `@flash_board/react/chart` when the host owns presentation and controls. Pass a viewer client, dashboard ID, chart ID, title, type and axes. The server still selects the saved query. Import `@flash_board/react/styles.css` once. Keep the root `Chart` for saved presentation, drill controls and CSV buttons.
- Use [ResultChart with a shared result](../tests/g13/compare.jsx) to switch renderers without a new query. Clear retained data on logout. Use a dedicated read-only database for the host checks.
