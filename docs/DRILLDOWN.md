# Explore a category and inspect its source rows

An Acme viewer selects the $2,600 US bar in the [orders example](AGENT_EMBEDDING.md). A useful drill shows the orders that contributed to the bar, keeps the US selection and excludes every Beta order. Check both the row identities and their sum before enabling that path.

Start with revenue by country. Click **US** to see its industries, then select an industry to compare products. Open **Source rows** to inspect the records in that selection without leaving the embedded dashboard. The host's tenant restrictions apply at every step, including CSV downloads.

The dashboard author decides which dimensions and detail columns viewers may explore. Viewers select values along that saved path; they cannot supply new field names or SQL.

## Add a path to a chart

Register an orders dataset exposing `id`, `tenant_id`, `country`, `industry`, `product`, `amount` and `status`. Replace `ORDERS_DATASET_ID` below with its returned ID. Save this definition with `flashboard dashboard create dashboard.json`:

```json
{
  "title": "Orders",
  "charts": [
    {
      "id": "revenue",
      "title": "Revenue by country",
      "type": "bar",
      "x": "country",
      "y": "total",
      "query": {
        "datasetId": "ORDERS_DATASET_ID",
        "dimensions": ["country"],
        "metrics": [{ "op": "sum", "field": "amount", "as": "total" }],
        "filters": [{ "field": "status", "op": "eq", "value": "paid" }],
        "orderBy": [{ "field": "country", "direction": "asc" }]
      },
      "drilldown": {
        "dimensions": ["industry", "product"],
        "details": {
          "columns": ["id", "country", "industry", "product", "amount"],
          "orderBy": [{ "field": "id", "direction": "asc" }],
          "limit": 100
        }
      }
    }
  ]
}
```

The existing `country` grouping is the first level. `drilldown.dimensions` supplies the next levels in order. Select a plotted category or a category cell in a table to move forward. A chart with a drill path uses its category clicks for that path; it does not also change a shared dashboard filter. Other charts keep their selections.

At every level, **Source rows** opens the allowed columns for the current selection. At the last level, selecting a category opens its source rows directly. Omit `details` to provide grouped exploration only. To offer source rows without another grouping, set `dimensions` to an empty array and provide `details`.

The service validates all declared levels and columns when saving the dashboard. A path supports up to five additional dimensions; each must be distinct. A detail definition allows 1–30 columns, a required sort using those columns, and 1–1,000 rows per page (default 100). Choose a stable ordering with a unique tie-breaker such as `id`; the service does not infer uniqueness. Concurrent source changes can still shift offset-based pages.

## Keep the meaning of a number clear

Each step retains fixed query conditions, semantic view conditions, applied date controls, mapped dimension controls and host-issued restrictions. Selecting US and Retail adds those conditions; it does not replace any existing restriction. A missing category adds a NULL condition.

Source rows come from the **registered dataset**. For a SQL dataset, these are rows returned by its saved SQL; they are not necessarily physical transactions from the original tables. For a joined dataset, the author remains responsible for its join grain.

Individual conditional metrics can apply different conditions to the same source. Source rows retain the chart's source conditions, rather than selecting the contributing rows of a particular numerator or metric. In the example, `status = paid` is a chart condition and therefore remains in detail queries. If it were only a condition on one metric, the detail table could include other statuses. Put a shared restriction in the query/view when all charts and details should obey it.

Semantic drill dimensions must be declared filterable. Source rows require a row-grain semantic view. Detail results expose the declared columns and raw values, without applying an aggregate metric's display format to unrelated columns.

## Return to an earlier view

Use the chart's **Overview**, category breadcrumbs or **Back** button. The dashboard's **Undo**, **Redo** and **Selection history** restore the chart path together with dimension and applied date selections. **Reset all** also clears paths and can itself be undone.

Changing a dimension/date control clears paths only on charts that it targets. Undo restores the prior control and paths together. Same-definition session renewal preserves the path and re-queries with current credentials; the detail page returns to its first page. Changing a saved chart query or drill definition clears the combined exploration history. Reloading clears it too. Paths are never persisted in URLs or browser storage.

## Query the same selection through an agent

Use the existing chart query endpoint through the client or CLI. Save this as `selection.json` to compare products inside US / Retail:

```json
{ "drill": { "values": ["US", "Retail"] } }
```

```bash
flashboard chart query DASHBOARD_ID revenue selection.json
```

To inspect the second page of the same scope, use:

```json
{ "drill": { "values": ["US", "Retail"], "details": true }, "page": 1 }
```

```bash
flashboard chart query DASHBOARD_ID revenue selection.json
flashboard chart export DASHBOARD_ID revenue source-rows.csv selection.json
```

Pages are zero-based. Pass ordinary `filters` and `dateFilters` alongside `drill` when reproducing the viewer's full selection. Configure the CLI with the current scoped session and origin as described in [embedding](EMBEDDING.md); do not place an administrator credential in the browser. A malformed/undeclared path returns a validation error or `INVALID_DRILL` without broadening the query.

The typed client accepts the same options in `queryChart` and `exportChart`. React's `onDrillChange(paths)` reports a chart-ID map of `{values, details?, period?, previousBuckets?}` selections; an overview chart is absent from that map. Renewal does not emit a duplicate selection callback. Iframe query-completion notifications use the existing protocol and do not disclose path values to the parent.

## Verify before embedding

Use two tenants with overlapping category names and independently known amounts. Check grouped totals, a NULL category, source pages, CSV, Undo/Redo and renewal. Confirm that a conflicting shared filter returns an empty result, rather than overriding the path or tenant policy. Verify that detail columns exclude fields you did not authorize.

A drill chart starts with one category or one time axis. Calendar fill, window calculations and aggregate-result filters cannot yet be combined with drill definitions; saving such a combination is rejected. Time ranges and date controls that restrict source rows are supported. Source inspection is bounded, not an unbounded export or automatic SQL lineage explorer.

## Start with a time trend

For a monthly revenue chart, keep one `timeDimensions` entry, for example `{"field":"occurred_at","grain":"month","as":"period"}`. Set the chart's `x` to `period`. Replace its drill declaration with:

```json
{
  "time": { "type": "timestamp", "grains": ["day", "hour"] },
  "dimensions": ["industry"],
  "details": {
    "columns": ["id", "occurred_at", "industry", "amount"],
    "orderBy": [{ "field": "id", "direction": "asc" }],
    "limit": 100
  }
}
```

Selecting a month now shows days; selecting a day shows hours; selecting an hour shows industries. Set `grains` to `[]` to go directly from the month to industries. Use an empty `dimensions` array with `details` to inspect source rows directly after the last time level.

Time grains proceed from larger to smaller: year, quarter, month, week, day, hour. Use only the grains the source and semantic view support. A week may cross a month boundary; all previous selections remain intersected, so rows outside the selected month stay excluded. DATE fields require `type: "date"`, a UTC calendar and no hourly level. TIMESTAMP fields use the explicit chart calendar or inherit the semantic view's timezone and week start.

For CLI/SDK calls, copy the exact bucket value returned by the query into `drill.values`; do not send a formatted axis label. For example, a New York March 2026 bucket begins at `2026-03-01T05:00:00Z`. The service resolves each selected bucket to its source interval, including daylight-saving transitions. Repeated hours remain distinct by offset. NULL time buckets restrict the source time field to NULL.

The path supports at most six time levels and five subsequent category levels. Existing ranges, date controls and time selections share the ten-range query bound. Fixed ranges and tenant restrictions remain active even when the selected bucket is larger. The renderer uses the service's resolved range annotation as the authority; it does not calculate timezone boundaries itself. Undo, renewal, scoped CSV and source-column restrictions work as described above.

## Compare the rows behind two periods

**New in 0.2.2.** Use matching builds of the server, CLI and renderer. Check `flashboard schema chartQuery` for `drill.period` before combining a comparison with a drill path.

Suppose US revenue was $120 on March 10 and $100 on February 10. To investigate the $20 increase, select the point on either series, then choose **View data**. With a market dimension after the day level, you see both amounts for US in the same row. Select **US** and switch between **Current rows** and **Previous rows** to inspect the two sets of records. Download CSV from the detail table to export the selected side. Switch back to the grouped result for a comparison export.

For a daily timestamp comparison aligned by position, set `drilldown.time` to `{"type":"timestamp","grains":[]}`, `dimensions` to `["market"]` and declare the permitted `details` columns and order. Use the actual dataset fields. The time type must match the comparison. A category-only comparison can start directly at a market and omit `time`.

To reproduce a click on the earlier series in a UTC chart, send the same options to chart query or export. In this example, the previous series returned the exact key `2026-02-10T00:00:00Z`.

```json
{
  "drill": {
    "values": ["2026-02-10T00:00:00Z", "US"],
    "previousBuckets": [0],
    "details": true,
    "period": "previous"
  },
  "page": 0
}
```

- `previousBuckets` lists zero-based **time selections** taken from the previous series. Omit it when all keys came from the current series. Do not include category positions.
- `period` chooses **which rows to read**. Change it to `"current"` to inspect March without changing the selected pair. Omit both `details` and `period` to keep comparing groups at an intermediate level.
- The service pairs buckets by position inside the active windows, including custom baselines, then clips each interval to its window. A partial month stays partial. If a position exists on only one side, the result carries `onlyPeriod` and the other button is disabled. A missing partner is never replaced with a zero or an unrelated date.

Signed restrictions, applied controls and the declared detail projection stay in effect. A source row can still be excluded by an individual metric condition. Check that condition before reconciling the totals.
