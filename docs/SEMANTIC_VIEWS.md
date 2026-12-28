# Define a metric once and reuse it

One $90 order with three line items becomes three $90 rows after a join. A revenue metric that sums those rows will report $270 everywhere you reuse it. Decide what one row represents before you save the metric.

A semantic view gives your agent a reusable business definition above a table or SQL dataset. Charts reference metric IDs instead of copying formulas.

## Start with the right data grain

For this example, register an orders dataset exposing `id`, `tenant`, `country`, `amount` and `status`, with one row per tenant/order. A SQL dataset can join customer attributes first, provided it preserves that grain and correctly scopes all inputs. The `grain.keys` declaration documents the expected row identity. Enable the runtime guard below when queries must reject duplicate or NULL keys; it detects violations rather than repairing source data.

Use the explicit grain check below to test that declaration against actual data. Saving a view alone does not run the check, and a check result is not a permanent uniqueness constraint.

Do not use an already country-aggregated revenue dataset to count orders. Its rows no longer represent orders. For preaggregated data, define additive amount and order-count components and calculate their ratio after aggregation.

## Save the business definition

Start with [semantic-revenue.json](../examples/semantic-revenue.json), replace `DATASET_ID`, and save it as `revenue-view.json`. It defines:

- `revenue`: sum of order amount.
- `orders`: count of orders.
- `aov`: revenue divided by orders.
- A fixed `status = paid` condition applied to every metric in this view.
- `country` as a filterable dimension; `tenant` is not a viewer-editable filter.

```sh
flashboard schema semanticView
flashboard views create revenue-view.json
flashboard views list "average order"
```

The returned view has a stable generated `id`. Metric IDs such as `aov` are stable within that view and are unique across its dimensions and metrics. Renaming a label preserves references; removing an ID may break consumers and is checked before commit. Dimensions and metric source fields must exist in the registered dataset. Discovery returns descriptions, format annotations, grain and references without accessing database credentials.

The fixed condition is part of the business definition. Customer authorization still belongs to the host's signed identity/row policy or the database's native isolation. An author with direct dataset query access can query outside a semantic view; a view is not a replacement for database grants or application authorization.

## Find an existing metric before creating another one

Search business labels, descriptions, metric IDs or view names. The result is a compact catalog rather than every view's complete definition:

```sh
flashboard schema metricSearch
printf '%s\n' '{"search":"average order","limit":20}' | flashboard metrics list -
flashboard metrics get VIEW_ID aov
```

`metrics list` accepts an optional JSON file or stdin with `search`, `viewId`, `limit` (1–100, default 50) and `offset` (default 0). Each item identifies the metric by **viewId + id**, includes its view version, label, description, kind and display format. IDs are unique within a view, not globally. To continue a page, pass its `nextOffset` with the same search options; `null` means the end. Pages are ordered by view ID then metric ID. This is live metadata pagination, not a snapshot: restart discovery after concurrent model edits.

`metrics get` returns the definition, grain, dimensions, time declaration, fixed view condition and source-field references. `dependencies.direct` lists immediate operands; `dependencies.transitive` includes all operands reached through other metrics. `dependents` lists metrics that directly or indirectly rely on this one. For example, a chart selecting `aov` also appears in `revenue`'s usage list, with `direct: false` and `selectedMetricIds: ["aov"]`.

Use `viewVersion` as the condition when editing the containing view. Metrics share that view's revision; they do not have independent historical versions. `datasetVersion` identifies the registered source definition used by discovery. Neither revision proves the source data is unchanged or fresh.

Discovery requires `datasets:read` and the source connection's scope; it does not require database queries or a sample tenant identity. Results omit connections outside that scope and usages in dashboards containing any inaccessible connection. Embed viewers cannot access the catalog. `lineage: "declared-dataset-fields"` means fields referenced by the metric, its operands and fixed business conditions; it does **not** claim physical table/column lineage through arbitrary SQL, joins or runtime access policies. Raw SQL and connection credentials are not part of this response.

SDK equivalents are `client.listMetrics(options)` and `client.getMetric(viewId, metricId)`. The HTTP routes are `GET /api/metrics` and `GET /api/semantic-views/:viewId/metrics/:metricId`.

## Check your row grain against real data

```sh
flashboard schema semanticCheck
flashboard views check VIEW_ID
```

For a SQL dataset requiring parameters, provide the same author simulation context used to validate its source. For example, save a private `check-context.json` containing `{"identity":{"tenant":"your-approved-tenant"}}` and run:

```sh
flashboard views check VIEW_ID check-context.json
```

Include `values` when the SQL definition declares user parameters; unknown or missing parameters are rejected. Table datasets take no simulated SQL parameters. The operation requires `datasets:read` and `queries:execute`, along with access to the underlying connection. Embed tokens cannot call it.

The check applies the view's fixed condition and the SQL dataset's supplied parameter/identity context. It uses the existing bounded read-only query path to count source rows and rows with any NULL grain key, then searches for a group whose complete key occurs more than once. All 30 supported grain keys can participate. It does not select metrics, round values or return sample key values.

Inspect the returned `status` before proceeding:

| Status    | Meaning                                                                                  | Next action                                                                                |
| --------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `valid`   | Nonempty observed data has no NULL keys or detected duplicate full keys in this context. | Retain the result with your validation evidence; check other required contexts separately. |
| `invalid` | A NULL key or duplicate full key was found.                                              | Fix the source/join or the declared grain before relying on it.                            |
| `empty`   | The summary observed no rows.                                                            | Use a representative authorized context; empty data is not a uniqueness proof.             |

The response includes `sourceRows` and `nullKeyRows` as exact decimal strings, `duplicateKeyFound`, view/dataset versions and `checkedAt`. The context reports parameter **names**, not their values. A request can complete successfully while its status is `invalid`; automation must inspect status rather than treating HTTP 200 or CLI exit zero as proof.

This is an author-time observation, **not automatic JOIN safety certification**. Native PostgreSQL, DuckDB and SQLite combine the summary and duplicate observation into one statement (`consistency: "single-statement"`). Other adapters retain `"separate-read-queries"`; their two observations can see different source states. Metadata/version changes and credential revocation during checking are rejected. Results are not persisted or reused as authorization, and timeouts/unsupported operations return an error rather than a successful check. Checking one simulated tenant does not prove correctness for every tenant or repair incomplete tenant keys.

## Reject incorrect grain during execution

A successful check today cannot guarantee that tomorrow's import or JOIN still has one row per declared key. In 0.8.1, enable `grain.enforce` on the saved semantic view to recheck its grain **inside the same database statement as each semantic query**:

```json
{
  "kind": "rows",
  "keys": ["tenant_id", "order_id"],
  "enforce": true
}
```

This fragment replaces the view's `grain` object; use `views update` with the full definition and its observed asset version. Keep every part of the business identity, including tenant keys. If order 42 belongs to two tenants, `["order_id"]` is not globally unique. The check does not infer missing tenant keys or turn an unsafe SQL JOIN into a secure one.

The current supported paths are native PostgreSQL, DuckDB and SQLite, for table/joined datasets and saved SQL datasets. In 0.8.1, extracted PostgreSQL/psycopg2, DuckDB and SQLite/pysqlite also execute these checks in one statement; their broad `capabilities` remains unknown, so check the connection’s `sql` route and execute a scoped preview. Upgrade older extracted deployments to 0.8.1 before enabling this guard. Connector discovery exposes `capabilities.semanticGrainGuard`. Other adapters reject enforced queries with `SEMANTIC_GUARD_UNSUPPORTED`; they do not silently execute without the check. Missing/false `enforce` preserves existing behavior. A direct inline dataset query that does not reference this semantic view also has no view-grain contract.

For each enforced semantic query, the service checks for duplicate full keys and any NULL key in the authorized source, then returns its ordinary chart or detail result only when the check passes. `SEMANTIC_GRAIN_VIOLATION` rejects the query and CSV without returning duplicated rows, key values or incorrect metrics. Empty output, aggregate-result filters and later pages cannot hide a failed guard. Normal empty results, real NULL measure values, ordering and truncation retain their existing contracts; internal guard columns never appear in results or CSV.

The check covers the view's fixed `where`, source SQL parameters and identity, and the server-supplied row filters. Ordinary authored query filters and date windows do not narrow this grain check; an inconsistent key elsewhere in the authorized view can therefore reject a narrower chart. The same execution identity and user parameter values are used in all statement fragments. This deliberately checks the model's declared source grain rather than assuming a selective chart makes an incorrect model valid.

The database executes one statement through the existing read-only adapter and timeout/result budgets. PostgreSQL, SQLite and DuckDB statement behavior is tested, but a statement over remote or externally changing data is not a claim of global transactional isolation. The source can still change after the query completes. Checking adds grouping work and can scan the source more than once; measure its cost on your workload. A timeout is an error, never permission to skip enforcement.

This is runtime validation of a declared grain, including fan-out that duplicates a key. It does not repair JOINs, detect every incorrect business formula, prove relationship coverage, or automatically choose a relation path. Explicit one-hop lookup planning is described below; arbitrary relationship inference is not supported. Metadata version 22 stores the enforcement flag; take a backup before upgrading, and do not open the new metadata with older binaries.

## Query a metric and use it in a dashboard

Save `aov-query.json`, replacing both IDs:

```json
{
  "datasetId": "DATASET_ID",
  "semantic": { "viewId": "VIEW_ID", "metrics": ["aov"] },
  "dimensions": ["country"],
  "orderBy": [{ "field": "country", "direction": "asc" }]
}
```

```sh
flashboard query validate aov-query.json
flashboard query aov-query.json
```

For a SQL dataset requiring identity, the second command's author input also needs the appropriate top-level `identity` sample. Keep that sample out of saved charts. A semantic reference and inline `metrics`/`ratios` are mutually exclusive.

The response contains the requested dimensions and metric IDs. Unrequested intermediate operands are omitted. Filtering and ordering retain the existing structured-query contract. Only declared dimensions can be selected; only dimensions with `filterable: true` can be filtered by the author query or exposed through dashboard controls. Backend authorization restrictions may still use registered dataset fields that are not viewer controls.

Put the same reference in a chart:

```json
{
  "title": "Orders",
  "charts": [
    {
      "id": "aov",
      "title": "Average order value",
      "type": "metric",
      "y": "aov",
      "query": {
        "datasetId": "DATASET_ID",
        "semantic": { "viewId": "VIEW_ID", "metrics": ["aov"] }
      }
    },
    {
      "id": "countries",
      "title": "Average order value by country",
      "type": "bar",
      "x": "country",
      "y": "aov",
      "query": {
        "datasetId": "DATASET_ID",
        "semantic": { "viewId": "VIEW_ID", "metrics": ["aov"] },
        "dimensions": ["country"]
      }
    }
  ],
  "filters": [{ "field": "country", "label": "Country", "type": "text" }]
}
```

Save with `flashboard dashboard create dashboard.json` and follow [authenticated embedding](EMBEDDING.md). A SQL-backed view retains the dataset's required identity parameters: the host signs identity keyed by **dataset ID**, not view ID. The iframe and React component use the existing chart endpoint. CSV, filtering and session renewal resolve the same saved metric definition. Viewers cannot fetch or edit semantic definitions through their embed token.

When adding a second SQL dataset to an existing embedded dashboard, declare its required identity parameter in its own SQL definition and add that dataset ID to the host's trusted identity map. An identity for the first dataset does not scope the second. A required identity parameter without a signed value fails closed; a SQL source without an identity declaration must rely on separately configured database or signed row restrictions. In acceptance tests, compare exact tenant-scoped aggregates—searching the rendered text for an excluded source value cannot detect that value after it has been summed into another number.

## Why totals stay consistent

For two US orders of 10 and 20 and one CN order of 90, grouped AOV is 15 and 90. Total AOV is **120 / 3 = 40**, not the average of the group ratios, 52.5. The ratio is compiled from aggregate operands in the requested query scope. A zero denominator or missing numerator produces NULL, not a fabricated zero or infinity.

Ratios may reference aggregate metrics, calculations or other ratios. Missing references and cycles are rejected. Definitions can appear in any order: FlashBoard resolves their dependencies before execution. Selected outputs and all their dependencies are limited to 20 base aggregates and 40 derived metrics per query; larger graphs return `SEMANTIC_QUERY_LIMIT`.

## Compose profit and margin from existing metrics

Add these entries to the example's `metrics` array:

```json
[
  {
    "id": "cost",
    "label": "Estimated cost",
    "kind": "calculation",
    "op": "multiply",
    "left": { "metric": "revenue" },
    "right": { "value": 0.25 }
  },
  {
    "id": "profit",
    "label": "Estimated profit",
    "kind": "calculation",
    "op": "subtract",
    "left": { "metric": "revenue" },
    "right": { "metric": "cost" }
  },
  {
    "id": "margin",
    "label": "Estimated margin",
    "kind": "ratio",
    "numerator": "profit",
    "denominator": "revenue"
  }
]
```

The cost rate is an illustrative business assumption. With the sample revenue of 120, cost is 30, profit is 90 and margin is 0.75. Select `profit` and `margin` in the chart's semantic reference; unrequested source metrics remain absent from its result and CSV. Filtering, ordering and pagination on calculated outputs happen after calculation, while tenant restrictions and row filters happen before aggregation.

`calculation` supports `add`, `subtract`, `multiply` and `divide`. Each operand is either `{metric: "ID"}` or `{value: NUMBER}`; constants must be finite and within ±1e12. Optional `scale` multiplies the result and follows the ratio scale range, 0 through 1,000,000. These are bounded structured definitions, not arbitrary SQL, JavaScript or a new expression language. A selected calculation must ultimately depend on an aggregate metric.

NULL propagates through arithmetic; division by zero returns NULL. Division uses the existing dialect's approximate numeric promotion, so calculated ratios do not promise exact financial-decimal arithmetic. Other arithmetic preserves the engine's numeric behavior and overflow rules. No automatic zero filling, currency conversion, rounding or compensation for wrong source grain is applied.

## Display currency, percentages and precision

Add `format` to a metric definition to reuse its presentation across KPI cards, tables, chart tooltips and accessible point labels:

```json
{ "style": "currency", "currency": "USD", "precision": 2 }
```

The shared example formats revenue and average order value this way. The query response includes a `formats` map only for selected metrics with declared formats. It does not include hidden intermediate metric definitions. The iframe and React renderer apply these annotations automatically; a custom renderer can use them with its own number formatter.

- `number` groups digits and optionally fixes the number of decimal places.
- `currency` requires a three-letter uppercase currency code. Without explicit precision, the browser uses that currency's default decimal places. This is a display label, not currency conversion.
- `percent` treats the source as a fraction: `0.75` displays as `75.00%` with precision 2. Do not also set a ratio's scale to 100 unless you intend `75` to display as `7,500.00%`.
- `precision` is an integer from 0 through 12. Zero is a real value; NULL remains `—`. Missing and nonnumeric values are not coerced into zero.

Formatting uses the viewer's browser locale. Decimal strings are passed directly to native `Intl.NumberFormat`, avoiding an intermediate JavaScript number conversion that would lose large-integer precision. If a host runtime cannot format decimal strings exactly, the renderer retains raw text. Chart coordinates still use numeric values; display formatting does not change the query's arithmetic precision or imply exact geometric resolution for very large values.

Shared axes use a format only when all visible series agree; mixed-format series keep a numeric axis and show a short notice. Axis labels may be compact, while tooltips and data tables use the declared precision. Formatted table cells retain the original value in their tooltip. Existing unformatted charts retain their previous presentation.

**Query rows, filter values, sorting and CSV retain the raw database result.** For example, a displayed `$3,000.00` can export as `3000.0000000000000000` if that is the database's numeric representation. Formatting neither rounds stored results nor adds symbols to machine-readable exports. Changing a metric's format follows the same view-version and session-renewal rules as other definition changes.

## Declare safe rollups

For preaggregated data, set `grain.kind` to `aggregate` and list its grouping keys. Base measures currently permit `sum`, `min` and `max`; count, count-distinct and average are rejected. For a sum measure, `additiveOver` must explicitly list every grain dimension omitted by a query. An omitted dimension without that declaration returns `SEMANTIC_ROLLUP_UNSAFE`.

For example, daily order totals may declare an amount measure additive over `day` and `country`. Daily distinct-user counts generally cannot declare that property: summing them would double-count repeat users. Build the measure from raw identifiers or a supported database-side representation instead. FlashBoard checks the declared constraints; it cannot prove an author supplied correct business semantics. Time rebucketing of preaggregated datasets is currently rejected until an explicit temporal rollup model is implemented.

## Change a definition safely

```sh
flashboard views usage VIEW_ID
flashboard asset semanticView VIEW_ID
flashboard views update VIEW_ID revenue-view.json --if-version 1
```

Usage lists accessible dashboards, chart IDs and selected metric IDs. Updates validate the metric graph and dependent charts inside the same metadata transaction. Removing a referenced metric or making a dashboard filter unavailable returns `SEMANTIC_VIEW_IN_USE`. A stale version returns `REVISION_CONFLICT`; reload and merge instead of retrying unconditionally. A successful definition change advances the view version and dependent dashboard revisions, so their old embed sessions are rejected and must be renewed by the host.

Deleting a view used by a dashboard, or deleting a dataset used by a view, is blocked. Dataset changes must preserve semantic field references. Known SQL field-type changes are conservatively blocked while semantic views use that dataset; create a reviewed replacement dataset/view and move consumers before removing the old assets. Historical publishing/rollback remains later work.

To migrate a legacy chart, create a view with metric IDs matching its output aliases, then replace the chart's inline `metrics` and `ratios` with `semantic: {viewId, metrics}`. Keep compatible axes/series, dimensions, user parameters and filters. Validate and query the new definition against an independently known result before updating the dashboard. No automatic bulk conversion is performed.

## Describe relationships without changing query results

Use `relationships` to tell your agent how two views relate. These are validated model references, not implicit joins: querying the orders view continues to execute only its registered dataset. To query selected customer dimensions, opt into the lookup path below. Complex joins still belong in an explicit SQL dataset with the correct keys and tenant restrictions.

For example, an orders view may declare this relationship to a customer view on the same registered connection:

```json
{
  "relationships": [
    {
      "id": "customer",
      "targetViewId": "CUSTOMERS_VIEW_ID",
      "description": "Each order belongs to a customer within the same tenant",
      "cardinality": "many_to_one",
      "on": [
        { "source": "tenant", "target": "tenant" },
        { "source": "customer_id", "target": "id" }
      ]
    }
  ]
}
```

This is the `relationships` section to add to a complete view definition. Register `tenant` and `customer_id` in the orders dataset and dimensions first; the customer view must declare `tenant` and `id` dimensions with matching types and grain keys `["tenant", "id"]`. Identity fields may remain `filterable: false`. A modeler needs access to both views' underlying connections.

- The target view must exist. Relationship IDs are unique within the source view, and a key field cannot repeat on either side.
- Keys must be declared dimensions with equal declared types. No implicit string/number or date/timestamp casts are inferred.
- `many_to_one` requires every target grain key; `one_to_many` requires every source grain key; `one_to_one` requires both. Omitting `tenant` from the example is rejected. `many_to_many` describes a potentially multiplying relationship and does not authorize a safe aggregate join.
- Views must share one registered connection. This rule deliberately does not imply that arbitrary SQL datasets can be safely combined or that their parameter/identity contexts are equivalent.
- Changes are checked in the metadata transaction, including incoming relationships. Removing a key dimension, changing its type or grain, moving one dataset to another connection, or deleting a referenced view is rejected when it would invalidate the graph. `flashboard views usage CUSTOMERS_VIEW_ID` lists incoming relationship IDs alongside dashboard usage.

Relationship validation proves consistency of the **declarations**. It does not scan data for uniqueness, infer database constraints, prove tenant completeness beyond the declared grain, or prevent fanout in author-written SQL. Use `views check` on each endpoint to inspect its grain in a supplied author context; this does not check join coverage or establish a runtime cardinality guarantee. Graph cycles and self-references are allowed as descriptions; no recursive query traversal is performed. The explicit lookup query below adds runtime protection for supported simple relationships; a relationship declaration alone never changes an ordinary query.

## Group an existing metric by a related dimension

Suppose your orders view defines `revenue`, `orders` and `aov`, while a customer view exposes `industry`. You can group those existing metrics by customer industry without copying the revenue formula or creating a second orders dataset.

For 0.8.1, inspect `flashboard connectors`: the selected native PostgreSQL, DuckDB or SQLite path must report `semanticLookups: true`. Version 0.8.1 also supports the same lookup and mandatory grain guard on the three extracted SQL routes listed above; validate it with a scoped query instead of inferring support for other drivers. Use the relationship declaration above, including both tenant and customer keys. Both datasets must be plain registered tables or database views on the same connection. The customer view must expose `industry` as a dimension; make it filterable if the dashboard will offer an industry selector.

Save this as `industry-query.json`, replacing both IDs with the IDs returned by your service:

```json
{
  "datasetId": "ORDERS_DATASET_ID",
  "semantic": {
    "viewId": "ORDERS_VIEW_ID",
    "metrics": ["revenue", "aov"],
    "relatedDimensions": [
      {
        "relationshipId": "customer",
        "field": "industry",
        "as": "customer_industry"
      }
    ]
  },
  "dimensions": ["customer_industry"],
  "orderBy": [
    { "field": "customer_industry", "direction": "asc", "nulls": "last" }
  ]
}
```

Use the relationship ID from your root view's declaration; the example above must name that relationship `customer`. The `as` value becomes a query field. It must not collide with any root dataset column, metric ID or another selected alias. Only the selected customer dimensions become available; physical lookup columns and customer metric definitions are not implicitly exposed.

```sh
flashboard query validate industry-query.json
flashboard query industry-query.json
```

Validation does not execute the database. Compare the query with a known source total before publishing: the total AOV must be total revenue divided by total order count, rather than the average of industry AOVs. An authorized author query is not a tenant-scoped preview unless you supply an explicit simulation filter. Verify the saved chart again with the host-issued session before embedding.

Use this same query in a saved bar or table chart. Set the bar's `x` to `customer_industry` and `y` to `revenue`. A dashboard text filter may target `customer_industry`; declared category drill stages and source-detail columns may also use it. Query, iframe/React interactions and CSV share the same definition and runtime guard. CLI JSON input and the MCP `query_validate`, `query` and dashboard tools use the same schema; discover tools on your running version rather than assuming the public 0.8.1 package includes this feature.

The lookup is a LEFT JOIN. An order without a matching customer remains in the result under a NULL industry. Filtering that industry can remove unmatched rows, as ordinary SQL filtering does. The root view's fixed conditions, metric conditions and host row restrictions remain in force. Keep the tenant equality in the relationship: filtering the root tenant cannot correct an incomplete customer key.

Every lookup query checks the root grain and actual joined result in the **same database statement**, even if the root view omitted `grain.enforce`. Duplicate target matches, duplicate root keys or NULL root keys cause `SEMANTIC_GRAIN_VIOLATION` instead of an inflated metric. This checks the authorized matched domain; it does not prove global customer uniqueness or that every order has a customer. It may scan the source multiple times. Never disable policy or replace the guarded query with an unchecked join to suppress this error.

| Situation                     | What to do                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `SEMANTIC_LOOKUP_CARDINALITY` | Use a declared one-to-one or many-to-one target. Model intentional to-many analysis explicitly with the correct metric grain. |
| `SEMANTIC_LOOKUP_CONDITION`   | The target has fixed conditions that this lookup cannot preserve. Put the required join and conditions in a SQL dataset.      |
| `SEMANTIC_LOOKUP_SOURCE`      | SQL and already-joined datasets cannot be composed through this automatic path yet. Use a complete SQL dataset for that join. |
| `SEMANTIC_LOOKUP_ALIAS`       | Give the selected dimension an alias that does not overwrite a root column or metric.                                         |
| `SEMANTIC_GUARD_UNSUPPORTED`  | Choose a supported runtime or keep the analysis in an explicitly modeled source; do not silently remove enforcement.          |

A query supports up to three one-hop relationships with five equality keys each, at most 30 expanded dimensions and 200 registered columns. It does not traverse relationship chains or infer joins. Target business calendars are not imported: time grouping continues to use the root view's declared time field.

`views usage CUSTOMERS_VIEW_ID` now includes charts selecting customer dimensions; their `metricIds` is empty because their metrics belong to the root view. Target changes are validated against dependent dashboards. Removing a selected dimension or adding an unsupported fixed target condition is rejected until dependent charts are migrated. Compatible view changes and changes to the target dataset definition invalidate existing embed sessions. The host must obtain a fresh session. Concurrent definition or credential changes also cause the in-flight query to be rejected.

For charts that opt into explanations, the related-source list shows each selected relationship's dataset/model name and version plus exposed field aliases. It does not reveal physical table names, SQL, private conditions or identity values.

## API, permissions and current limits

| Operation            | API                                                              | SDK                                                              |
| -------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| Search/list          | `GET /api/semantic-views?search=...`                             | `listSemanticViews(search)`                                      |
| Read                 | `GET /api/semantic-views/:id`                                    | `getSemanticView(id)`                                            |
| Create/update/delete | `POST /api/semantic-views`, `PUT/DELETE /api/semantic-views/:id` | `createSemanticView`, `updateSemanticView`, `deleteSemanticView` |
| Usage                | `GET /api/semantic-views/:id/usage`                              | `semanticViewUsage(id)`                                          |
| Grain check          | `POST /api/semantic-views/:id/check`                             | `checkSemanticView(id, context?)`                                |
| Version              | `GET /api/assets/semanticView/:id`                               | `getAssetRevision("semanticView", id)`                           |

Reads use `datasets:read`; modeling uses `datasets:write`. Queries retain `queries:execute`, and dashboard operations retain their existing scopes. All routes enforce the underlying dataset's connection scope; hidden-source views and mixed-source dashboard usage are not disclosed. Changes, versions and audit records commit together.

Definitions may declare a default date/timestamp field and permitted grains through `time`, with a reporting timezone supported by the execution path. A query must request a declared time field/grain and inherits the view timezone and weekly start; a conflicting explicit timezone or week start is rejected. See [reporting timezones](REPORTING_TIMEZONES.md) for supported engines, daylight-saving behavior and raw CSV values. Format annotations are available to agents and applied by the renderer as described above. There is no general semantic join planner, cardinality inference, arbitrary expression language or full metric lineage explorer yet. These remain explicit P2/P3 work.

`tests/semantic-views.test.ts` runs the shared example on real SQLite and DuckDB, across JSON/SQLite metadata stores. It verifies independently known totals, tenant isolation, CSV projection, updates, revisions, dependencies, source scope, CLI usage and restart. `BROWSER_SEMANTIC_VIEW=1` makes the existing browser fixture resolve its aggregate charts through named metrics; combining it with `BROWSER_SQL_DATASET=1` exercises the SQL identity path. Local verification is separate from remote CI and public package/image acceptance.
