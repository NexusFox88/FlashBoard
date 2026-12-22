# Author and embed

All commands below are arguments to scripts/flashboard.mjs in this skill. Use the project working directory. stdout is JSON; stderr contains safe structured errors. Do not print private configuration files.

```text
doctor
connectors
connections list
connect Reporting
catalog CONNECTION_ID
schema dataset
datasets create dataset.json
datasets check DATASET_ID
query validate query.json
query query.json
dashboard check dashboard.json
dashboard create dashboard.json
init analytics-host
```

Inspect help and the specific schema instead of loading every schema. connect takes its URI from FLASHBOARD_CONNECTION_STRING, not a positional argument. Use catalog IDs/field names in the files; the generated authoring examples contain placeholders and are not a ready-made database schema. Expose fields required by the tenant policy. For updates, preserve IDs and pass the observed revision to dashboard update with --if-revision.

## Local iframe verification

Absolute ISO dates include start and exclude end; relative day/week/month/quarter/year ranges select complete previous periods. Match date versus timestamp to the source, inherit a semantic view's business calendar, and inspect returned `timeRange` boundaries together with independently expected totals. Do not substitute browser-local dates or let a viewer override signed identity. See [date range examples](../../../docs/TIME_RANGES.md). Check the live schema before using this extension with a released service.

If that schema also includes `current`, `rolling` and `instant`, distinguish calendar-to-date from elapsed hours: timestamp current periods stop at the service cutoff, date-only periods include all of today, and rolling hours require timestamps. Inspect `start`, `end` and `rangeKind`; use exact instant bounds to repeat a window, without claiming a data snapshot. Renewal and fresh exports re-evaluate dynamic cutoffs.

init writes a new host directory, with .env.example, AGENTS.md, authoring JSON examples, server.mjs and browser modules. Create a credential-free policy.json containing the explicit row-filter array agreed for this preview; [] deliberately allows all rows. Then run the bundled helper from the application directory:

```sh
node /path/to/this/skill/scripts/configure-host.mjs analytics-host DASHBOARD_ID policy.json
```

It reads the same private project/service config paths as the runner and creates the host .env with owner-only permissions, excluding it from Git. It never prints credentials or overwrites an existing .env. Do not read tokens into model context or pass their literal values through tool arguments. The helper uses the generated loopback host defaults; inspect .env.example for public settings. For a remote service, ensure its browser-visible PUBLIC_APP_URL is configured correctly; do not invent an origin.

Start npm start in the generated directory and verify the iframe at http://127.0.0.1:4175. If that port is occupied, adapt the public host settings with a local script without printing or copying private values into tool arguments. The starter has no login and should not be exposed publicly. Only the backend-issued short-lived session goes to the browser.

## Existing authenticated application

Read the generated README's authenticated backend integration section and authenticated-session.mjs. Wire its separate identity, permissions and signing callbacks to the existing application. Derive row policy from verified user/tenant identity. Mount the backend-returned session URL in an iframe and use session.mjs and embed-events.mjs for renewal and one-way status notifications. Configure HTTPS and EMBED_PARENT_ORIGINS before exposing the service.

For React embedding, install matching @flash_board/react@0.4.0 and @flash_board/client@0.4.0 plus React. EmbeddedDashboard receives a short-lived token, dashboardId and baseUrl from the authenticated backend; never use an admin token in React. Session renewal belongs to the host.

A useful handoff includes saved resource IDs, changed app files, the working local/application URL, query comparison evidence, filter/CSV/renewal results and remaining deployment work. Keep session tokens and credential-bearing URLs out of the handoff.

### Viewer date selection

Bind controls to explicit chart IDs and declared date/timestamp fields, inheriting a semantic calendar where possible. Validate the dashboard before saving. Defaults and presets are preferences, not access restrictions: keep required limits in saved queries and backend-issued policies. Verify an explicit selection, a cleared control and renewal against expected totals. CLI chart query/export accepts a JSON object containing `dateFilters`; legacy filter arrays still work. See [the date control tutorial](../../../docs/DATE_CONTROLS.md). An iframe calendar notification reports only an active-control count; use chart completion and query results to verify execution.

### Period comparisons

Use `comparison` only when the connected service's live query schema includes it. Prefer named metrics, inspect both resolved windows, and verify current, previous, difference and fractional change rate against independent expected values. Ratios must be recomputed per period. A zero/NULL baseline produces a NULL rate. Fixed ranges and ordinary viewer date controls intersect both periods, so a current-only date filter can remove the baseline; never remove an authorization restriction to restore it. For a trend, use exactly one matching time dimension and explicitly set `comparison.timeAlignment: "position"`. This pairs the nth calendar bucket of each window and returns both original dates; it does not imply matching weekdays or clock hours across DST. Keep both date columns in CSV, put trailing NULL current dates last, and verify unmatched buckets rather than converting them to zero. At most 1,000 buckets per period are allowed. Buckets with no authorized rows on either side are omitted unless calendar filling is explicitly enabled. For grouped bars choose current/previous `series` without `y`. See [comparison authoring and limits](../../../docs/COMPARISON_WINDOWS.md).

### Calendar filling

When the live query schema exposes `timeSeries`, use `{fill:"calendar"}` with one matching time dimension and an explicit `timeRange` (or position-aligned comparison). Inspect `timeSeries.missingField`: no source records, source NULL and real zero are distinct; do not coalesce all missing metrics to zero. Keep missing flags in exports. The authored range anchors the grid; viewer date filters restrict records without replacing that range. Group domains come only from authorized rows within the windows. Verify these semantics against expected data before embedding. See [calendar filling](../../../docs/CALENDAR_FILL.md).

### Cumulative and moving metrics

Check the connected query schema for `windowMetrics`. Use `running_sum` only for additive SUM/COUNT inputs; never sum bucket averages, ratios or distinct counts. Use `moving_average` with an explicit bucket count and optional non-NULL `minPeriods`. Calendar fill is required so missing dates occupy a position. Validate at least one missing/NULL/zero case and a later page: windows compute before result filtering/paging, inside each authorized dimension group. A mean of bucket ratios is not a combined business ratio. Keep raw metrics and missing flags visible for interpretation; see [window metrics](../../../docs/WINDOW_METRICS.md).

### Editable comparison periods

When the live dashboard schema supports dateFilters[].comparison, declare a comparison control with a defaultRange and baseline, targeting saved compared charts on their existing field/type. Reuse dateFilters selections shaped `{kind:"comparison",range,baseline}`; omit the key for author defaults. Null/ordinary-range selections cannot disable a comparison. Keep fixed query ranges and signed policies separate: changing periods never removes them. Validate current/prior expected totals, draft/apply/reset, same-session renewal and CSV. Omit target calendar overrides to inherit the saved comparison/semantic calendar.

### Shared dimension controls

Inspect the live dashboard schema before using filters[].targets. Declare one logical field key with chartId/source-field bindings only when the datasets use the same category values and meaning. Normalize mismatched codes in the dataset first. Omitted targets mean the same source field on every chart. Keep signed source row restrictions outside viewer mapping. Query/export using logical keys; verify expected values across differently named fields, an unmapped chart, clearing, renewal and tenant isolation. Clicks select exposed eq/contains dimensions, not metrics or time buckets.

### Verify exploration history

Test dimension selection followed by an applied date/comparison change, Undo/Redo, Reset all and direct history return. Restored controls must use the current scoped session and match independent expected totals/CSV. Same-definition renewal preserves history; changed definitions/dashboard or remount clear it. Relative periods resolve again at query time. Never encode bearer tokens or user filters into persistent history URLs. Up to 50 changes plus initial defaults are retained in memory. See [selection history](../../../docs/FILTER_HISTORY.md).

## Category exploration and source rows

Check the live chart schema for `drilldown` before authoring. Keep one root category and declare subsequent dataset fields in order; only expose the required detail columns with stable ordering. Semantic path dimensions must be filterable, and source details require a row-grain view. For a time root, declare `drilldown.time: {type, grains}` with progressively finer grains, then optional category dimensions. Use exact returned bucket values, not formatted labels. The service inherits the semantic calendar and intersects all selected intervals. Avoid calendar fill, window metrics and aggregate-result filters on drill charts. Combine drill with comparisons only if the live chartQuery schema includes drill.period. For paired time keys, list zero-based previous-series indices in previousBuckets. Inspect each side with details:true and period:"current" or "previous". Respect onlyPeriod when no matching time bucket exists. Repeat the same selection for CSV. Use chart query/export options `{"drill":{"values":["US"],"details":true},"page":0}` with current scoped credentials. Verify expected totals and detail rows, NULL categories, tenant exclusion, paging, CSV and history/renewal. Details reflect the registered dataset and chart source conditions, not physical SQL lineage or one conditional metric's contributors. See [drill tutorial](../../../docs/DRILLDOWN.md).

## Explain numbers to embedded viewers

Inspect the live schema for `showExplanation` before enabling it. Publishing with a service credential also requires `datasets:read` alongside `dashboards:write` within its connection scope. This publishes registered dataset/model names and selected metric/dependency formulas, labels and descriptions; review those as viewer-facing content. Query with `{explain:true}` and compare the graph and scoped result against the intended metric. Fixed policy values and SQL remain private; missing freshness is null, never query completion time. Source-row explanations describe registered records, not individual metric contributors or inferred SQL lineage. Use the request ID for administrator audit correlation, without giving viewers audit access. See [result explanations](../../../docs/EXPLAINING_RESULTS.md).

## Enforce declared grain

Inspect the connector's `semanticGrainGuard` capability before saving a view with `grain.enforce: true`. On supported native PostgreSQL/DuckDB/SQLite, this checks duplicate/NULL keys in the same database statement as semantic queries, chart detail and CSV. Include the complete business/tenant key. An author-time `views check` result is not a reusable guarantee; inspect its status and consistency. On `SEMANTIC_GRAIN_VIOLATION`, repair the source JOIN or grain declaration and verify known totals; never remove enforcement or row policy just to obtain a result. Ordinary authored query filters/date windows do not narrow the checked source domain. This flag alone does not request relationship planning or prove that a JOIN included all tenant keys. See [grain guidance](../../../docs/SEMANTIC_VIEWS.md#reject-incorrect-grain-during-execution).

When a requested grouping belongs to a related semantic view, inspect its declared relationship and the connector's `semanticLookups` capability. Queries may select `semantic.relatedDimensions: [{relationshipId, field, as}]`; retain the root metric IDs. Include complete tenant/business keys, select only exposed target dimensions, and use unique aliases in dimensions, filters or declared drill/detail columns. Native PostgreSQL/DuckDB/SQLite enforce grain checks automatically for this path. To-many relationships, composed SQL sources and fixed target predicates need explicit SQL modeling; do not discard conditions to make the lookup validate. Compare known totals, query the saved chart with an actual host-issued session, and verify CSV. Changes to selected target definitions invalidate old sessions. See the [lookup tutorial](../../../docs/SEMANTIC_VIEWS.md#group-an-existing-metric-by-a-related-dimension).

## Review an existing analytics project

Use `pull` in a clean directory, `validate` offline and `plan` against the mapped environment. Check both changed and affected assets. Keep the preview URL private. Require review before applying. Stop on drift and re-plan without overwriting local changes. Verify the published and restored totals.

Use a scoped `FLASHBOARD_TOKEN` and supply `FLASHBOARD_PROJECT_VALIDATION` privately for SQL. The preview needs a server-side rule. Keep the session file outside Git and never display its URL. Use a separate publisher identity and the approved digest for `apply` and `rollback`. [Review workflow](https://flashboard.mintlify.site/releases#preview-and-promote-a-git-change).
