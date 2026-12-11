# Give every chart an explicit reporting period

Development source only. Date ranges are not in the published 0.1.3 packages or images. Upgrade the service, schema, CLI and renderer together and back up metadata before using this extension. The metadata format is v11; historical 0–10 files migrate through the existing loader.

Use a date range when a customer asks for “last month's revenue” or “orders from March 8 through March 14.” FlashBoard resolves the business calendar on the server, applies it before aggregation, and returns the exact boundaries with the result. The browser's local timezone does not choose which orders count.

## Query a custom period

Save this as `query.json`, replacing the dataset ID and field names with your registered source:

```json
{
  "datasetId": "ORDERS_DATASET_ID",
  "timeRange": {
    "field": "ordered_at",
    "type": "timestamp",
    "timezone": "America/New_York",
    "range": {
      "kind": "absolute",
      "start": "2026-03-08",
      "end": "2026-03-15"
    }
  },
  "metrics": [{ "field": "revenue", "op": "sum", "as": "revenue" }]
}
```

Run `flashboard query validate query.json`, then `flashboard query query.json`. Preflight checks the definition; execute the query to check actual source behavior. Put the same query in a saved chart to use it in an iframe or React embed.

**The start date is included; the end date is excluded.** This example includes March 8–14 in New York. It resolves to `2026-03-08T05:00:00Z <= ordered_at < 2026-03-15T04:00:00Z`. The elapsed duration is 167 hours because daylight saving begins inside this week. Do not replace the calendar interval with seven fixed 24-hour durations or a `23:59:59` end timestamp.

`type: "timestamp"` means source values represent instants. Prefer a native timestamp with timezone; normalize business-local naive timestamps in a trusted SQL dataset first. `type: "date"` means a date-only column such as `invoice_date`: the same request compares `2026-03-08 <= invoice_date < 2026-03-15`, without shifting the stored dates into UTC. The declared type must match the source meaning. SQLite timestamp strings must use its supported ISO date/time forms, including offsets; numeric Unix epochs require explicit normalization.

## Keep a chart on the last complete period

Replace the `range` above with:

```json
{ "kind": "relative", "unit": "month", "count": 1 }
```

This is the previous complete calendar month, not the last 30 days. For a request on March 18, the range is February 1 up to, but excluding, March 1. Available units are `day`, `week`, `month`, `quarter` and `year`, with a count of 1–1000. Two months means the two complete months before the current month. Year and quarter use the ordinary January-based calendar, not fiscal periods.

For the previous Sunday-to-Saturday week, use `unit: "week"` and set `weekStart: 7` alongside `timezone`. ISO weekdays are 1 Monday through 7 Sunday. Omitted timezone and week start mean UTC and Monday. Relative ranges exclude the current incomplete period; today-to-now, month-to-date and rolling-hour windows are not implemented by this contract.

The server resolves a relative range once for each chart query and freezes its dates for that execution. Reloading or renewing after a calendar boundary can legitimately produce a new period. Separate chart requests are not an atomic dashboard snapshot. The public input does not accept a caller-provided clock. To reproduce a result's period, use its returned `startDate` and `endDate` in an absolute range; this reproduces the period, not a historical snapshot of mutable source data.

## Reuse your semantic calendar

A query with `semantic: {"viewId":"VIEW_ID","metrics":["revenue"]}` may also contain `timeRange`. Use the view's declared time field and dimension type, and keep that dimension filterable. Omit `timezone` and `weekStart` to inherit the view's calendar. Conflicting settings, a different time field or a non-filterable dimension return `SEMANTIC_TIME_INVALID`.

Date ranges AND together with fixed view conditions, ordinary filters and signed host restrictions. They never broaden a tenant policy. SQL datasets retain their mandatory signed identity parameters. An embedded viewer cannot replace the saved range by submitting `timeRange` in a chart query; that input is rejected. Declared [date controls](DATE_CONTROLS.md) add optional selections without replacing this saved range.

## Inspect and export the result

The response's `timeRange` contains the field, type, timezone, week start, `startDate`/`endDate`, and actual inclusive `start`/exclusive `end` comparison values. The React renderer and iframe show the resolved dates beside the chart, including empty results. CSV contains only the rows for that range and retains raw values; it does not add metadata rows to the CSV. The browser exports the displayed result snapshot. A fresh CLI export executes the query again, so a relative period may advance between calls.

Dates must be valid ISO `YYYY-MM-DD` values from year 0100 through 9999, in increasing order. NULL source dates do not match. A timestamp range covering only a civil date that never existed in that timezone returns `INVALID_TIME_RANGE`. Temporal's start-of-day behavior selects the first valid instant of each local date. Range resolution uses the service's ICU timezone data; grouping uses database timezone data, so deployments should keep both current.

## Supported execution paths

| Path                         | Date-only ranges            | Timestamp ranges in a business timezone |
| ---------------------------- | --------------------------- | --------------------------------------- |
| Native PostgreSQL, DuckDB    | Verified                    | Verified                                |
| Native SQLite                | Verified                    | Verified with ISO timestamp storage     |
| Extracted PostgreSQL, DuckDB | Verified through SQLAlchemy | Verified through SQLAlchemy             |
| Other engines                | Not implemented             | Not implemented                         |

Native supported descriptors advertise `dateRanges: true`. Extracted inventory remains capability-null: verify the actual query against your selected source. Unsupported paths fail explicitly. SQLite range filtering can resolve business-zone boundaries in the service even though its time **grouping** remains UTC-only; these are separate capabilities.

SQLite's built-in date functions operate at millisecond precision. Normalize timestamps to that precision before relying on exact boundary inclusion there; this path does not claim microsecond or nanosecond fidelity. PostgreSQL and DuckDB retain their native timestamp comparison precision.

Calendar arithmetic reuses [Temporal polyfill](https://github.com/js-temporal/temporal-polyfill), including its upstream ISC notice. Bound comparisons reuse the existing native compiler and SQLAlchemy; source credentials and identity remain on the server. Acceptance tests use independent expected values in `tests/time-range.test.ts`, plus real iframe renewal and CSV checks. They do not certify every historical timezone or every connector.
