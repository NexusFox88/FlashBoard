# Add cumulative totals and moving averages

Development source only: these query extensions are not included in public npm or container version **0.1.3**. Upgrade the service, CLI and renderer together after backing up metadata. Window metrics are persisted in metadata v16.

Use a cumulative total to track revenue earned since the start of a reporting period. Use a moving average to smooth daily values while preserving the underlying daily series. Both calculations run in the database over the authorized calendar, before result filtering, sorting and pagination.

## Create a daily revenue trend

Start with the [filled daily revenue query](CALENDAR_FILL.md#create-a-complete-daily-series) and add:

```json
{
  "windowMetrics": [
    { "op": "running_sum", "field": "revenue", "as": "cumulative_revenue" },
    {
      "op": "moving_average",
      "field": "revenue",
      "as": "revenue_average_7d",
      "periods": 7
    }
  ]
}
```

This is a fragment to merge into the query, not a standalone query. Keep `timeSeries: {"fill":"calendar"}`, one matching time dimension and its explicit reporting range. Save the complete query as `revenue-trend.json` and run:

```bash
flashboard query validate revenue-trend.json
flashboard query revenue-trend.json
```

The result keeps the daily `revenue`, adds both calculated columns and retains the source-absence flag. For a line chart, set `x: "day"` and use:

```json
{
  "series": [
    { "field": "revenue", "label": "Daily revenue" },
    { "field": "cumulative_revenue", "label": "Cumulative revenue" },
    { "field": "revenue_average_7d", "label": "7-day average" }
  ]
}
```

Remove the chart's single-series `y` when specifying `series`. With a semantic query, `field` references a selected named metric. Its number/currency/percent format carries to the window output; CSV retains raw values.

## Understand the calculation

`running_sum` adds the selected metric from the start of the reporting range through each date. It accepts additive SUM and COUNT metrics. It rejects sums of averages, ratios, distinct counts and arbitrary calculations: adding daily distinct users does not produce monthly distinct users, and adding daily conversion rates does not produce a period conversion rate. Define a separate correctly aggregated metric for those business questions.

`moving_average` averages the current bucket and the preceding `periods - 1` buckets. `periods` counts buckets at the selected grain: seven daily buckets, seven weekly buckets and seven hourly buckets are different windows. A missing date occupies a bucket because calendar filling is required. The calculation does not silently reach beyond the authored range to find more history.

Both operations use SQL's ordinary NULL semantics: ignore NULL contributions, return NULL if no non-NULL values exist, and include real zero values. A cumulative value may therefore carry forward through a date with no records. The original metric and missing flag remain available; the accumulated number is not evidence of activity on that date.

For daily inputs `[10, 7, 0, NULL, NULL]`:

| Day | Daily value | Cumulative | 2-bucket average | 2-bucket average with `minPeriods: 2` |
| --- | ----------: | ---------: | ---------------: | ------------------------------------: |
| 1   |          10 |         10 |               10 |                                  NULL |
| 2   |           7 |         17 |              8.5 |                                   8.5 |
| 3   |           0 |         17 |              3.5 |                                   3.5 |
| 4   |        NULL |         17 |                0 |                                  NULL |
| 5   |        NULL |         17 |             NULL |                                  NULL |

The optional `minPeriods` requires that many **non-NULL observations** in the frame. It defaults to one and cannot exceed `periods`. Set it to the full window size when a partially observed average would mislead users. A moving average of a ratio is explicitly the arithmetic mean of bucket ratios; it is not a recomputation from combined numerators and denominators. Label it accordingly.

## Preserve scope and ordering

- Each dimension combination has an independent calculation, including NULL dimension values. Groups come only from the authorized, filtered source.
- Source filters, semantic conditions, SQL identity bindings and signed restrictions apply before aggregation and windows. Viewer date controls intersect source rows but retain the authored calendar grid, as described in [calendar filling](CALENDAR_FILL.md#keep-the-calendar-and-filters-distinct).
- Windows always follow the actual ascending bucket dates. Sorting the result descending or by revenue does not change the calculation order.
- Aggregate filters run after window calculations. Filtering the output to days with zero revenue does not remove earlier days from their cumulative totals or moving frames.
- Pagination runs last. A later page does not restart the total or forget the preceding buckets. CSV exports the same authorized result, with ordinary row limits and truncation reporting.
- Session renewal retains the selection. A fresh query re-evaluates dynamic reporting ranges using the service cutoff; it does not promise a database snapshot shared with the previous response.

For [position-aligned comparisons](COMPARISON_WINDOWS.md), the current and previous periods calculate their own windows before differences and change rates are derived. An output such as `cumulative_revenue` gains `__previous`, `__change` and `__change_rate` columns. If one period has no corresponding calendar bucket, its window value stays NULL rather than carrying a value into a nonexistent date.

## Supported scope

A query supports at most ten window metrics; each moving frame supports 1–1,000 buckets. Inputs must be existing selected base/ratio/calculated metrics; one window cannot reference another. Output names must be unique, including generated comparison and missing-flag columns. Existing calendar planning, query duration, result-byte and row limits still apply.

Real execution is verified on native PostgreSQL, DuckDB and SQLite, and extracted PostgreSQL/DuckDB. Native adapters declare `windowMetrics`; a connector without this capability is rejected before dispatch. Other extracted engines reject unsupported calendar operations. This does not certify every connector in the inventory.

Implementation reuses SQL window functions and SQLAlchemy `over(rows=...)` over the existing authorized aggregate query. No JavaScript result accumulation, additional service or cache is introduced. Tests in `tests/calendar-fill.test.ts` cover independent expected totals, grouped partitions, NULL and zero, minimum observations, paging/filter order, semantic formats, comparison periods and SQL identity isolation. The browser and installed-package checks exercise the same saved definitions.
