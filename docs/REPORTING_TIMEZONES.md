# Group events in your customer's reporting timezone

Development source only; this capability is not in the published 0.1.3 packages or images. Upgrade the service, CLI and renderer together, with a metadata backup. The current metadata version is 17 (comparison controls; v16 introduced window metrics; v15 introduced calendar filling; v14 introduced comparison time series; v13 introduced period comparisons; v12 introduced current/rolling/instant ranges; v11 introduced date controls; v10 introduced date ranges; v9 introduced configurable week starts); the loader accepts versions 0–16 and rejects newer fields smuggled into older envelopes.

An order placed at `2026-01-01T04:30:00Z` belongs to December 31 in New York. Choose the reporting timezone in the saved query or semantic view so the KPI breakdown, graph, table and CSV use the same bucket boundaries. A browser's local timezone does not decide query grouping.

## Set the timezone in a query

```json
{
  "datasetId": "EVENTS_DATASET_ID",
  "timeDimensions": [
    {
      "field": "occurred_at",
      "grain": "day",
      "as": "period",
      "timezone": "America/New_York"
    }
  ],
  "metrics": [{ "field": "amount", "op": "sum", "as": "revenue" }],
  "orderBy": [{ "field": "period", "direction": "asc", "nulls": "last" }]
}
```

Save as `query.json`, run `flashboard query validate query.json`, then `flashboard query query.json`. Reuse the query in a chart with `x: "period"` and `y: "revenue"`. Omit `timezone` to preserve the existing UTC behavior. Use an IANA name such as `Asia/Shanghai`, `Asia/Kathmandu` or `America/New_York`; abbreviations and arbitrary numeric offsets are rejected.

The source should contain actual instants, preferably a native timezone-aware timestamp. Naive dates/timestamps are interpreted in the executor's UTC session; adding a reporting timezone does not reinterpret a naive business-local source. Normalize that source explicitly in a trusted SQL dataset first. The application's signed identity and row restrictions still apply before aggregation.

## Keep all charts on one business calendar

Set the semantic view's `time` declaration:

```json
{
  "field": "occurred_at",
  "timezone": "America/New_York",
  "grains": ["hour", "day", "week", "month", "quarter", "year"]
}
```

This is the `time` section of a complete view definition, not a standalone view. Its field must be a declared date/timestamp dimension. A semantic chart inherits this timezone when it omits its own; explicitly selecting a different timezone returns `SEMANTIC_TIME_INVALID`. Changing the view's timezone advances revisions and invalidates old embed sessions. Aggregated semantic sources still cannot be rebucketed without a safe rollup model.

## Choose the start of your business week

For a Sunday-to-Saturday reporting week, add `weekStart: 7` to a weekly time dimension:

```json
{
  "field": "occurred_at",
  "grain": "week",
  "as": "week",
  "timezone": "America/New_York",
  "weekStart": 7
}
```

The ISO weekday numbers are 1 Monday, 2 Tuesday, 3 Wednesday, 4 Thursday, 5 Friday, 6 Saturday and 7 Sunday. Omission preserves Monday. `weekStart` is rejected on a non-weekly query dimension; it does not change monthly or yearly boundaries or introduce fiscal week numbering.

To make the calendar reusable, add `weekStart: 7` beside `timezone` in the semantic view's `time` section. Weekly charts inherit that setting; an explicit different start returns `SEMANTIC_TIME_INVALID`. A view without a week-start declaration uses Monday. Changing the view calendar advances revisions and invalidates old embed sessions. Query/CSV/iframe use the same saved definition and signed restrictions.

Week boundaries are calculated in the reporting timezone, then converted to instants. New York's Sunday week beginning March 8, 2026 ends at March 15 local midnight, **167 elapsed hours** later. The November 1 week lasts **169 hours**. Adding a fixed seven-day duration to an instant would give the wrong boundary; the implementation shifts/truncates local calendar values using the existing database functions instead.

Native PostgreSQL and DuckDB, and their extracted SQLAlchemy paths, support all seven starts with their reporting timezone support. Native SQLite supports all seven starts in UTC using its existing datetime functions; its bucket strings retain the existing UTC-naive representation. Native descriptors advertise `configurableWeekStart`. Other routes reject a non-Monday request until they implement the capability. Extracted connector inventory remains capability-null, so verify the query on the selected engine.

## Read the result correctly

Results keep bucket starts as instants. The API adds `timezones: {"period":"America/New_York"}` so the renderer formats that column in the business timezone. Plot labels, accessible point labels and tables show the offset. During the November clock change, the two `01:00` hours remain separate: one is GMT-4, the other GMT-5. Spring's nonexistent hour is not synthesized. NULL timestamps remain a NULL bucket; no zero filling is performed.

CSV and SDK rows retain the raw bucket instant rather than the localized display label. A day can span 23 or 25 hours; do not reconstruct calendar boundaries by adding 24 hours. Saved queries support [absolute and relative complete-period ranges](TIME_RANGES.md). [Interactive date controls](DATE_CONTROLS.md) are available in development source; [period comparisons](COMPARISON_WINDOWS.md) and opt-in [calendar filling](CALENDAR_FILL.md) are also available in development source.

## Connector support and verification

| Execution path                    | Reporting timezone support                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Native PostgreSQL / DuckDB        | Supported; descriptor advertises `reportingTimezones: true`                                              |
| Extracted PostgreSQL / DuckDB     | Supported through SQLAlchemy; inventory remains capability-null, so execute a bounded verification query |
| Other native or extracted engines | Non-UTC requests are rejected; existing UTC queries keep their previous behavior                         |

The implementation reuses database timezone conversion and truncation, plus SQLAlchemy expressions in the extracted runtime. It does not maintain a separate daylight-saving calendar. Server ICU and database timezone-data versions may differ; an accepted IANA name still requires source execution to verify availability. Historical ambiguous or nonexistent local midnight boundaries follow the database's timezone rules.

Real-engine tests cover all four listed execution paths: New York spring and autumn transitions, separate repeated hours, Monday weeks across years, February 29, month/quarter/year boundaries, Kathmandu's 45-minute offset, NULLs and tenant exclusion. See `tests/reporting-timezones.test.ts`; browser tests additionally cover iframe plot/table labels and raw CSV. These checks do not certify every IANA timezone or unsupported connector.

Database references: [PostgreSQL datetime functions](https://www.postgresql.org/docs/current/functions-datetime.html) and [DuckDB timezone functions](https://duckdb.org/docs/stable/sql/functions/timestamptz).
