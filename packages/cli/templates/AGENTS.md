# Flashboard integration instructions (Claude / Codex / other coding agents)

This directory is a generated host starter. Never expose admin credentials or database URIs in output, committed files, browser bundles or command arguments. Never send email.

Use the installed `flashboard` CLI. `flashboard help` returns JSON commands. Commands accept JSON files or `-` stdin; parse stdout as JSON. On failure inspect stderr's error.code and exit code. Do not assume table or column names.

1. Operator supplies FLASHBOARD_URL and FLASHBOARD_ADMIN_TOKEN through the environment, plus a read-only FLASHBOARD_CONNECTION_STRING (PG_CONNECTION_STRING is a legacy fallback). The Flashboard server must be able to reach that database.
2. `flashboard connect "Reporting"` registers, tests and discovers the database. Inspect returned catalog; do not print environment values.
3. `flashboard datasets create dataset.json`: {name,connectionId,schema,table,columns}. Choose only fields needed and authorization fields required by the host.
4. `flashboard query query.json`: {datasetId,dimensions:["field"],metrics:[{field:"numeric_field",op:"sum",as:"total"}],filters:[],limit:100}. Confirm types and actual results. Only registered fields are available. No raw SQL. Joins are registered in the dataset, never supplied as query overrides.
5. Author a dashboard: {title,charts:[{id,title,type:"bar",x:"dimension",y:"total",query:{...}}],filters:[{field:"dimension",label:"Filter",type:"text"}]}. Chart types: bar, line, table, metric. `flashboard example DATASET_ID` is a sales-shaped example only; adapt all field names to the catalog. Validate with `flashboard dashboard validate dashboard.json`, then create with `flashboard dashboard create dashboard.json`. Save returned ID. Updating uses `dashboard update ID file` and invalidates existing sessions.
6. `flashboard chart query DASHBOARD_ID CHART_ID filters.json` verifies the saved query. filters.json is an array, e.g. [{field:"country",op:"eq",value:"US"}]. To verify scoped access, mint using `flashboard embed DASHBOARD_ID policy.json`, then run chart query with FLASHBOARD_TOKEN and FLASHBOARD_ORIGIN. Treat embed stdout as secret; do not put it in logs. Policy: {expiresIn:900,allowedOrigins:["https://your-renderer-origin"],rowFilters:[...]}. All authorization fields must be in every chart dataset. User filters cannot override rowFilters.
7. Configure this project's .env from .env.example with the returned dashboard ID, correct service origins and an explicit row policy. Run npm start. In an existing app, move signing into its authenticated backend and derive rowFilters from trusted user identity. Credentials remain on the backend. The frontend uses the returned URL in an iframe. For the same renderer origin and dashboard path, assign the refreshed scoped URL to the existing iframe; its token reader handles hash changes and preserves filter/panel state.
8. Verify in browser: initial values, filter changes, clear filter, scoped data isolation, refresh session and full page reload. Report actual evidence and remaining limits, never claim unperformed tests.

Do not guess authorization policy. Use explicit [] only if all dataset rows are intentionally available to the viewer. The generated host is loopback-only, with a fixed local policy and no login; adapt it to the destination project's authentication before deployment.

For time-series charts use `timeDimensions:[{field:"your_timestamp_field",grain:"month",as:"period"}]` with a metric, then set chart x to period and y to the metric alias. Grains are hour/day/week/month/quarter/year; grouping uses UTC and Monday-start weeks. Inspect the actual catalog before selecting the timestamp field. Sort by the period output alias. Filter original timestamps using gte and lt for an inclusive-start/exclusive-end range; do not use output aliases as row permission fields. Null timestamps remain a null bucket, and absent intervals are not filled automatically.

Resource cleanup uses `flashboard dashboard delete ID`, `flashboard datasets delete ID`, and `flashboard connections delete ID`. These delete metadata, not source data. Delete only resources the user intends to remove. If stderr reports RESOURCE_IN_USE, inspect error.details.dependents and update or remove those dependencies first; do not blindly cascade. A missing ID returns NOT_FOUND. Deleting a dashboard invalidates future reads by its existing embedded sessions.

Export the authorized result of a saved chart with `flashboard chart export DASHBOARD_ID CHART_ID new-file.csv [filters.json|-]`. It applies the same session scope and filters as chart query. stdout is JSON metadata, not CSV; check truncated and warning. CSV data is written to a new private file, never overwriting an existing file. This exports at most the query limit, not every source row. Text formula prefixes are neutralized for spreadsheet use; use chart query JSON when original text/type fidelity is required. Do not export data to shared locations unless the user intends that destination.

The generated host automatically renews before expiry and retries transient errors three times. It updates the scoped URL on the same iframe. For the same renderer origin and dashboard path, the renderer consumes the new token fragment and preserves filters and expanded panels while revalidating access and querying fresh data. Keep the iframe instance stable; a full reload, origin change or dashboard change resets its state. SESSION_TTL_SECONDS can be set from 10 to 3600 for verification or policy; default 900. Signing and row restrictions remain in the backend.

Before authoring against an existing connection, run `flashboard connections connector ID` and inspect its capabilities, then read its catalog. Choose only supported aggregates, time grains and filter operators; respect maxRows explicitly when lower than 1000. A null capability declaration means unknown, not unlimited support. UNSUPPORTED_QUERY details explain which operations need revision; never remove tenant restrictions to work around an unsupported filter.

Use `flashboard schema dataset`, `flashboard schema query` and `flashboard schema dashboard` to fetch the running service’s input formats. After inspecting connector capabilities and catalog, run `query validate query.json` and `dashboard check dashboard.json` before execution/persistence. Fix structured errors, then execute a bounded real query to verify types, access and results. Preflight neither executes SQL nor proves source availability. Offline `dashboard validate` checks the document only.

For rankings and time series intended to work across databases, inspect nullOrdering and explicitly set `orderBy[].nulls` to first or last. Add a stable tie-breaker where equal sort keys affect limited results. Native null order is retained when the option is omitted.

Use count_distinct with a field for unique entity counts. Use aggregateFilters on metric aliases for thresholds after grouping; keep row selection in filters. Inspect the adapter’s aggregateFiltering flag and aggregate list first. Never move signed tenant restrictions into aggregateFilters; row authorization must apply before aggregation.

When editing an existing dashboard, read its current definition and updatedAt, then pass `--if-revision UPDATED_AT` to dashboard update. On REVISION_CONFLICT, reload and merge changes deliberately; never retry the old full document with a freshly substituted revision. Keep id/createdAt/updatedAt out of the input definition.

When a saved dataset stops working or the source schema changes, run `flashboard datasets check ID`. Inspect status, missingColumns, availableColumns and dependentDashboards. A drifted diagnostic still exits zero; database failures are separate errors. Review repairs with dataset update and dashboard preflight, then run a bounded query. Do not auto-register new columns or remove tenant restrictions to make a check pass.

### Recovering from data-source failures

`DATABASE_ERROR` includes `details.reason` and `details.retryable`; older servers may omit these. Inspect JSON stderr rather than matching human messages. The TypeScript client exposes validated `error.databaseFailure` on ApiError.

- `authentication`, `connection`, `tls`: ask the operator to check the configured source identity, address or certificate. Never print the URI/password, disable TLS validation, or invent credentials.
- `permission`: use an already authorized reporting relation or ask the operator to grant the intended SELECT access. Do not remove row restrictions or switch to an administrator credential.
- `source_changed`: refresh `catalog` and `datasets check`; reconcile the dataset definition with current schema and dependent dashboards before updating.
- `invalid_query`: inspect the catalog's field types and connector capabilities; fix the structured query. Do not keep replaying the same query.
- `timeout`, `resource_limit`: narrow the query, reduce grouping cardinality or ask the operator to review source capacity. A small output LIMIT does not necessarily reduce aggregation work.
- `cancelled`: inspect operator cancellation or source timeout conditions before retrying; the reason alone cannot distinguish them.
- `unavailable` with retryable=true: retry a read with bounded backoff; stop and report if the source remains unavailable. Do not blindly replay connection/dataset updates.
- `unknown` or absent details: report the safe code and affected Flashboard resource ID for operator diagnosis. Do not guess from message text or request raw secrets/logs in a prompt.

Never weaken signed embed policies to resolve a source error. A failed request does not prove a metadata mutation committed or failed; inspect current state before repeating a mutation.

### Deploying the iframe

For a publicly hosted integration, have the Flashboard operator set EMBED_PARENT_ORIGINS to a JSON array containing this application's HOST_ORIGIN, and restart the HTML-serving service. This is a server-wide browser framing policy. Token allowedOrigins/FLASHBOARD_IFRAME_ORIGIN still refer to the Flashboard renderer origin, not this host. Never change token origins to work around a frame-ancestors rejection. If the frame is blocked before the app loads, inspect the HTML response CSP and any proxy X-Frame-Options headers; nested embedding requires every ancestor to be allowed. The studio is not embeddable; use `/embed/:id`. For a separately hosted renderer, its own hosting layer must set the policy. Unset parent configuration retains unrestricted framing for older deployments; an empty JSON array denies all framing.

### Revoking embedded access

To invalidate all previously issued sessions for one dashboard, use the administrator command `flashboard dashboard revoke-embeds DASHBOARD_ID` (SDK: revokeEmbeds). The result contains the new revision; dashboard content is preserved. This affects every existing viewer of that dashboard, not one user or one token. Inspect the current revision before retrying an uncertain response, because another revocation also invalidates sessions issued since the first call. Subsequent conditional edits must use the new revision.

Reissue a session only when the host's authorization policy still permits access. This command does not disable the host's session signer or automatic renewal: remove a user's host-side authorization when access should remain terminated. Old requests already authorized may finish and exported data cannot be recalled. Do not try to resolve an intentionally revoked session by weakening row filters or switching credentials.

### Excluding filter values

Inspect the connector's filterOperators before using `{"field":"country","op":"not_in","value":["US",null]}`. `not_in` accepts an array of at most 100 scalars and works for source filters, metric-alias aggregate filters, signed row filters and exposed interactive fields. It excludes the listed values: NULL is excluded only when explicitly present, and an empty array excludes nothing. Do not assume SQL NOT IN's NULL behavior. Signed filters are always ANDed with viewer filters; do not use a denylist as a substitute for the host's tenant authorization policy.

For table pagination, save an explicit orderBy with a unique tie-breaker and a limit for page size. Use `flashboard schema chartQuery` and `flashboard chart page DASHBOARD_ID CHART_ID ZERO_BASED_PAGE [FILTERS_FILE]` to inspect later pages with the same scoped credentials. The iframe renders Previous/Next automatically for ordered table charts. CSV download exports the visible page only. Offset pagination does not hold a snapshot across database changes.

For averages or rates derived from aggregates, inspect the query schema's `ratios` field. Define base metric aliases first, then a ratio referencing those aliases; `scale: 100` produces a percentage. A zero denominator produces NULL. Ratio outputs can drive metric/plot/table charts and post-aggregation filters. Do not assume exact decimal arithmetic or a percentage-of-total window calculation.

For conditional counts/sums (for example conversion rates), add `filters` to each metric. These conditions narrow only that metric within the already authorized rows; keep the denominator metric unfiltered when appropriate. Query/interactive filters still affect every metric. No matching rows yield 0 for counts and NULL for other aggregates. Metric filters reference source columns; ratio operands reference base metric aliases.

For a comparison chart, use bar/line `series: [{field,label?,color?}]` with up to eight unique query-output fields and an explicit x. Omit y when using series. For example, compare total and a conditional subtotal from the same scoped query. Colors must be six-digit hex values. Series share one axis, so compare compatible units; use explicit query ordering for time lines. NULL values remain gaps, not zeros. Run dashboard check before saving; chart details and CSV preserve all returned columns and exact original values.

For mixed AND/OR conditions, inspect filterExpressions in the connector descriptor and use query.where, metric.where or query.aggregateWhere. Each accepts a Filter leaf or `{all:[...]}` / `{any:[...]}`; maximum four group levels, ten children per group and one hundred expression leaves per query. Existing flat filters are ANDed with the expression. Signed tenant and interactive filters remain separate AND restrictions. Aggregate expressions reference metric/ratio aliases only. Run query validate/dashboard check before execution. Schema output uses standard $defs/$ref for repeated definitions; follow those references when inspecting nested shapes.

For VALIDATION_ERROR, inspect each details entry's code, path and pointer. Pointer is an escaped JSON Pointer into your submitted document; fix that field and retry preflight. The SDK exposes validated ApiError.validationIssues. An issues_truncated marker means additional errors remain: correct the reported issues and validate again. Unknown-property names are intentionally omitted; compare your document with the live schema. A union-shape error can point to an entire expression. Do not treat successful structural repair as successful database execution or relax signed row restrictions.

For literal text search, inspect contains in connector.filterOperators and use `{field, op:"contains", value:"substring"}`. It is case-sensitive and does not interpret SQL wildcards. Value must be a string without NUL. For interactive search set a dashboard filter to type text and op contains; use variable-length text columns. Source NULL does not match; empty API needles match non-NULL strings, while an empty UI control disables that control. Keep signed tenant policies separate, preflight, and verify with a bounded actual query. This is not full-text ranking or regex search.

### Registering joined datasets

Inspect the connection's `capabilities.joins` and the catalog first. Use `flashboard schema dataset` for the running server's exact format. A dataset may contain up to three same-connection LEFT/INNER joins from its root table. Each join specifies `{type,schema,table,on:[{base,joined}],columns:[{field,as}]}`. ON names are physical columns; `columns` at the dataset root contains every exposed field, including the joined `as` names. Joined aliases must be unique. Chart queries, interactive controls and signed policies use those exposed names. ON keys are not automatically exposed. Cross-connection joins, arbitrary ON expressions and chained relationships are not supported.

If business IDs repeat across tenants, include both the business ID equality and tenant equality in ON. A signed restriction on the root does not repair an incorrect relationship. Inspect uniqueness/cardinality using the actual source: multiple matches multiply rows and may inflate aggregates. Do not invent a relationship or silently deduplicate. LEFT unmatched fields are NULL; a WHERE filter on a joined field may remove those rows.

Register with `datasets create`, inspect `datasets check` (including `relations[].missingColumns` for non-exposed keys), preflight and run a bounded real query, then create the dashboard and verify a scoped `chart query`. Changing a join through `datasets update` revokes affected dashboards' old sessions; rename alone does not. Reissue through the authenticated host. Never omit tenant conditions or switch to admin queries to make an embed test pass.

Multi-series bar/line charts automatically expose interactive legend toggles in the renderer. These affect only visible marks and axis scaling; data details/CSV retain all authorized output fields. Do not treat hiding a series as an authorization control or remove source restrictions. No additional query field or backend capability is needed. Visibility survives filter/session refresh for the same chart definition, and resets on definition changes or full reload.

### Arranging an embedded dashboard

Inspect `flashboard schema dashboard` before authoring. Each chart may declare `layout: {span: 3..12, newRow?: true}` in a twelve-column grid; omit it for the default half-width card. Use compact metric cards, an 8/4 primary/secondary split and full-width (12) detail tables as needed. `newRow: true` starts a new row. Array order is visual/reading/keyboard order; there is no automatic dense packing. At component widths of 751–1100px spans below six expand to six, and at 750px or below cards stack. Heights follow content; no arbitrary CSS or coordinates are accepted.

Preflight, save, then inspect the actual embedded result at wide and narrow widths. Updating layout uses the normal conditional dashboard update and invalidates previous embed sessions; renew through the authorized host. Layout never changes SQL or access restrictions.
