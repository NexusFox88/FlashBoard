# Show dates with no records

Development source only: public npm and container version **0.1.3 does not include calendar filling**. Upgrade the service, CLI and renderer together after backing up metadata. Calendar filling was introduced in metadata v15; v16 added window metrics and the current v17 adds comparison controls. Versions 0–16 migrate through the shared loader.

A daily revenue chart should show a gap when no orders were recorded, and a zero when orders really totalled zero. Add `timeSeries: {"fill":"calendar"}` to keep every date in a chosen reporting window. FlashBoard performs the aggregation and filling in one database statement, using the same signed tenant restrictions as the rest of the dashboard.

## Create a complete daily series

Register a dataset exposing `occurred_at` and `amount`, then save this as `daily-query.json`, replacing `DATASET_ID`:

```json
{
  "datasetId": "DATASET_ID",
  "timeDimensions": [{ "field": "occurred_at", "grain": "day", "as": "day" }],
  "timeRange": {
    "field": "occurred_at",
    "type": "timestamp",
    "range": { "kind": "absolute", "start": "2026-03-01", "end": "2026-03-06" }
  },
  "timeSeries": { "fill": "calendar" },
  "metrics": [
    { "field": "amount", "op": "sum", "as": "revenue" },
    { "op": "count", "as": "orders" }
  ],
  "orderBy": [{ "field": "day", "direction": "asc" }],
  "limit": 100
}
```

```bash
flashboard query validate daily-query.json
flashboard query daily-query.json
```

The example includes March 1 through March 5; the end is exclusive. Use a line chart with `x: "day"` and `y: "revenue"` to embed it. Named metrics work too: replace `metrics` with `semantic: {"viewId":"VIEW_ID","metrics":["revenue","orders"]}`. The semantic view must permit the time dimension and calendar. Author previews require explicit tenant restrictions or SQL identity simulation; embedded queries take identity and restrictions from the host-issued session.

The response includes `timeSeries` with `field`, `grain` and `missingField`. For the alias `day`, every row includes the boolean `day__missing`. Inspect this flag alongside your metrics:

| Source records in a date bucket            | `orders` | `revenue` | `day__missing` |
| ------------------------------------------ | -------- | --------- | -------------- |
| No records after filters and authorization | 0        | NULL      | true           |
| One record whose amount is NULL            | 1        | NULL      | false          |
| One record whose amount is 0               | 1        | 0         | false          |

The flag describes source-record absence, not whether an individual metric has a value. A condition attached to one metric can exclude all of its contributions while `day__missing` remains false. SUM, AVG and ratios are never automatically replaced with zero. COUNT follows its ordinary SQL meaning; a count of a nullable field can be zero even when records exist.

The line renderer leaves NULL values as gaps and plots real zero values. View data shows the missing flag. CSV keeps raw dates, raw numbers and boolean flags; NULL cells are empty, so retain the flag column when processing an export. Session renewal preserves viewer filters and reloads the same saved definition under the renewed authorization.

## Keep the calendar and filters distinct

Ordinary fill requires exactly one time dimension, aggregate or semantic metrics, and an explicit matching `timeRange`. The field, source type and reporting calendar must agree. The range may use any supported absolute, relative, current, rolling or instant specification. Hourly buckets require a timestamp field. Buckets respect the reporting timezone, week start and daylight-saving boundaries; partial first/last buckets read only inside the selected range.

The saved range defines the grid. Additional source filters and dashboard date controls restrict records **without shrinking or replacing that grid**. For example, a March 1–6 grid with a March 3–4 viewer restriction still returns five dates, with missing flags on the dates excluded by that restriction. This distinction is deliberate: clearing a viewer control cannot clear the authored range or signed policy. For ordinary filled queries, interactive replacement of the authored reporting window remains separate work. Filled comparisons can use declared [comparison controls](COMPARISON_CONTROLS.md) to change both windows.

With a dimension such as `segment`, FlashBoard fills dates only for dimension combinations actually present in the authorized, filtered source within the window. NULL dimension values remain valid groups. It does not discover hidden tenants or invent categories from a global catalog. If no authorized rows exist, an ungrouped query returns the empty calendar; a grouped query returns no rows because it has no authorized group domain.

## Fill comparison periods

For a comparison, use `comparison.range` instead of `timeRange`, keep one matching time dimension, set `comparison.timeAlignment: "position"`, and add the same `timeSeries` option:

```json
{
  "comparison": {
    "range": {
      "field": "occurred_at",
      "type": "timestamp",
      "range": {
        "kind": "absolute",
        "start": "2026-03-01",
        "end": "2026-03-06"
      }
    },
    "baseline": {
      "kind": "absolute",
      "start": "2026-02-01",
      "end": "2026-02-06"
    },
    "timeAlignment": "position"
  },
  "timeSeries": { "fill": "calendar" }
}
```

This is a replacement fragment for the query above. Remove its `timeRange` unless that additional intersection is intentional. Both sides keep their original dates and gain separate flags: `day__missing` and `day__previous_missing`. Response `timeSeries.previousMissingField` identifies the second flag. A group present only in the baseline remains visible, with missing current values. Buckets absent on both sides are now emitted. Unequal calendar lengths retain NULL dates on the side with no bucket; see [comparison alignment](COMPARISON_WINDOWS.md) before interpreting a positional match as a calendar anniversary.

## Limits and verification

At most 1,000 buckets are planned per period. Grouping can produce more rows than buckets; normal query limits, truncation, paging, timeout and result-byte limits still apply. Use chronological ordering for a trend. Aggregate filters may reference missing flags and deliberately remove filled rows. Generated flag names must be unique and no longer than 128 characters.

Real execution is verified on native PostgreSQL, DuckDB and SQLite, plus the extracted PostgreSQL and DuckDB connector routes. Native routes advertise `calendarFill`; unsupported routes reject the operation rather than silently dropping it. This evidence does not certify every connector in the inventory. [Cumulative totals and moving averages](WINDOW_METRICS.md) are available as explicit window metrics in development source.

Implementation reuses the existing Temporal calendar planner, bound SQL CTEs and SQLAlchemy Values. It adds no service or result-merging runtime. Tests in `tests/calendar-fill.test.ts` cover signed tenant scope, NULL groups, baseline-only groups, semantic metrics, SQL identity parameters, filtering, paging and CSV; the real Chromium suite covers iframe filters and session renewal at desktop and narrow widths.
