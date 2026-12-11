# Compare revenue across periods

Development source only: public npm and container version **0.1.3 does not include period comparisons**. This implementation supports KPI totals, dimension-grouped comparisons and explicitly position-aligned time series through the query API, CLI, iframe/React and CSV.

Use a comparison to ask “How much revenue did we earn last month, and how did that differ from the preceding month?” Both periods reuse the same metric definitions and authorization. You do not need to save two charts or calculate a percentage in your host application.

## Create a comparison

Save this as `comparison-query.json`, replacing `DATASET_ID` and the registered field names:

```json
{
  "datasetId": "DATASET_ID",
  "metrics": [{ "op": "sum", "field": "amount", "as": "revenue" }],
  "comparison": {
    "range": {
      "field": "occurred_at",
      "type": "timestamp",
      "timezone": "UTC",
      "range": { "kind": "relative", "unit": "month", "count": 1 }
    },
    "baseline": "previous_period"
  }
}
```

Run `flashboard query validate comparison-query.json`, then `flashboard query comparison-query.json` with an author credential. Inspect the returned `comparison.current` and `comparison.previous` boundaries before accepting the totals. At any point in April 2026 this example compares March with February. An author query needs explicit tenant restrictions or SQL identity simulation when relevant; an embedded query receives its restrictions from the signed session.

For a named metric, replace `metrics` with `semantic: {"viewId":"VIEW_ID","metrics":["revenue"]}`. The semantic view must declare the filterable time field and its calendar. Ratios and calculations are recomputed from each period's operands; comparing average order values does not average the values of individual groups.

A metric chart with `y: "revenue"` displays the current value plus Previous, Change and Change rate. To compare categories, add `dimensions: ["segment"]` to the query and use a bar chart with `x: "segment"` and `series: [{"field":"revenue","label":"Current"},{"field":"revenue__previous","label":"Previous"}]`. Omit `y` when using `series`.

## Compare two trends

Add one time dimension and explicitly opt into positional pairing:

```json
{
  "datasetId": "DATASET_ID",
  "metrics": [{ "op": "sum", "field": "amount", "as": "revenue" }],
  "timeDimensions": [
    { "field": "occurred_at", "grain": "day", "as": "period" }
  ],
  "comparison": {
    "range": {
      "field": "occurred_at",
      "type": "timestamp",
      "timezone": "America/New_York",
      "range": { "kind": "relative", "unit": "month", "count": 1 }
    },
    "baseline": "previous_period",
    "timeAlignment": "position"
  },
  "orderBy": [
    { "field": "period", "direction": "asc", "nulls": "last" },
    { "field": "period__previous", "direction": "asc", "nulls": "last" }
  ]
}
```

Run the same validate/query commands. For a line chart use `x: "period"` and the current/previous `series` from the bar example. Both original dates appear in labels, point descriptions, data details and CSV. Response `comparison.series` identifies the alignment, grain, current date field and previous date field.

“Position” means first calendar bucket against first calendar bucket, second against second, and so on. It does **not** promise the same weekday, day-of-year or hour of the clock. For example, a 23-hour spring-forward day paired against a 24-hour day has one trailing baseline-only bucket. Comparing a leap February with a non-leap February leaves February 29 unmatched. Both actual dates remain available; no date is stretched or reassigned to hide the difference.

The comparison range defines the calendar. The time dimension must reference that same field; an explicitly supplied timezone/week start must match. Hour, day, week, month, quarter and year grains use the existing reporting calendar. Date-only fields cannot use hourly buckets. The first and last bucket are clipped to their actual window, so partial periods do not read outside their bounds. Overlapping custom windows are supported: a source record can contribute to its own bucket on each side without multiplying either aggregate.

The date columns are `period` and `period__previous`. If one period has fewer buckets, its date and SUM values are NULL on the unmatched side; COUNT remains zero. By default, buckets with no authorized source rows on either side are not emitted. Add `timeSeries: {"fill":"calendar"}` to opt into [calendar filling](CALENDAR_FILL.md), including separate source-absence flags for both periods. Ordering by current date with NULL last, then previous date, retains chronological position for trailing baseline-only rows. Explicit metric sorting instead orders by that metric, just as in ordinary queries.

At most **1,000 calendar buckets per period** are allowed, independently of the result-row limit. Reduce the window or choose a coarser grain when validation rejects it; pagination cannot bypass this planning bound. Native PostgreSQL/DuckDB/SQLite declare `periodComparisonSeries`; extracted PostgreSQL/DuckDB have real execution coverage. Backend query timeouts and result limits continue to apply.

## Read the result

For every selected numeric output `revenue`, the query also returns:

| Column                 | Meaning                                     | Example   |
| ---------------------- | ------------------------------------------- | --------- |
| `revenue`              | Current-period value                        | 230       |
| `revenue__previous`    | Baseline value                              | 150       |
| `revenue__change`      | Current minus baseline                      | 80        |
| `revenue__change_rate` | Difference divided by the absolute baseline | 0.533333… |

Change rate is a fraction, displayed as **53.33%**, and is NULL when the baseline is zero or NULL. A negative baseline uses its absolute magnitude: -100 to -50 gives +50 and +50%. Missing SUM values stay NULL; COUNT over an empty side is zero. A group present in only one period remains visible. No “new customer = 100% growth” value is invented.

Generated names must be unique and at most 128 characters. Ordering and aggregate filters can reference them. Semantic currency/number formats carry to Previous and Change; Change rate uses percent formatting. CSV keeps raw numbers and all selected comparison columns. Database decimal arithmetic computes differences before approximate floating-point division; the source/driver's numeric limits still apply.

## Keep both periods within the same access policy

Both periods execute in one SQL statement using conditional aggregates. Saved filters, semantic conditions, SQL identity bindings, signed row restrictions, `timeRange`, `timeRanges` and viewer controls apply to **both** periods. A fixed March-only restriction will therefore exclude February baseline rows. The comparison does not relax it.

Ordinary date controls intersect the comparison; they do not replace its current window. Explicitly declared [comparison controls](COMPARISON_CONTROLS.md) let viewers select both periods through the dateFilters input. Viewers still cannot submit a replacement top-level `comparison` object. Same-dashboard session renewal preserves ordinary filters; a fresh query or export re-evaluates a relative comparison against its own service cutoff.

Native PostgreSQL, DuckDB and SQLite advertise `periodComparisons`. Extracted PostgreSQL and DuckDB have real integration coverage; their inventory still reports unknown capability metadata, so validate against the actual deployment. Other routes reject this operation. This is not certification of every connector, timezone or workload.

Two periods need explicit boundaries before their numbers can be compared. Both windows use the same reporting field, date/timestamp type, timezone and week start. The planner reads the supplied service time once. It neither queries a database nor removes a saved filter or tenant restriction.

## Choose the baseline

Use `previous_year` for a calendar anniversary. For a custom baseline, replace the string with a date-range specification, for example `{"kind":"absolute","start":"2025-02-01","end":"2025-03-01"}`. It uses the same field, type and calendar as the current window; responses identify this as `mode: "custom"` and `alignment: "explicit"`.

| Current window                           | Previous period                                                                                           | Previous year                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Previous complete month, quarter or year | The preceding complete period of the same calendar unit                                                   | Shift both local endpoints back one calendar year |
| Previous N complete units                | The preceding N complete units                                                                            | Shift both local endpoints back one calendar year |
| Custom absolute dates                    | The same number of calendar days immediately before the start                                             | Shift both local endpoints back one calendar year |
| Current period to date                   | The preceding calendar period at the same elapsed calendar-day and wall-clock progress, capped at its end | Shift both local endpoints back one calendar year |
| Rolling hours or exact instants          | The same elapsed duration immediately before the start                                                    | Shift both local endpoints back one calendar year |

All endpoints use an inclusive start and exclusive end. A calendar week can be 167, 168 or 169 hours across daylight saving. Equal-length calendar windows therefore need not have equal elapsed durations. Rolling and exact-window previous-period comparisons retain their elapsed durations.

## Compare incomplete periods explicitly

For New York month-to-date at March 18, 2026, 08:15:30.123, the current window starts March 1 at midnight. The previous-period window runs from February 1 at midnight through February 18, 08:15:30.123. The two cutoffs have different UTC offsets; both retain the same local wall-clock progress.

At March 31 at noon, the February baseline has already reached its end. It stops at March 1 midnight and reports `clamped: true`; it does not spill into March or pretend February had 31 days. Date-only windows include today's whole date, consistently with the existing current-period contract.

Calendar progress counts days since the start of the period. For a quarter or year this may differ from shifting the end date by three months or one year. For example, Q1-to-date on March 18, 2026 uses 76 elapsed calendar days, so the preceding quarter reaches December 16, 2025 at the same local time. The explicit previous-year mode instead uses the calendar anniversary. These are distinct comparison rules.

## Handle leap days and clock changes

Previous-year comparison constrains February 29 to February 28 when the target year has no leap day. The result reports `clamped: true` when an endpoint's day changes. It does not claim matching weekday alignment or equal elapsed duration.

The existing Temporal library resolves local-time gaps and overlaps. A nonexistent local time moves forward by the gap; an ambiguous time uses the earlier instant. Returned UTC boundaries make that choice inspectable. A nonempty current range whose calendar anniversary collapses into an empty baseline is rejected, rather than inventing a zero-valued comparison. Unsupported historical bounds or a skipped local date are also rejected.

An empty current timestamp period exactly at its starting midnight is valid and has an empty baseline. This differs from losing a nonempty interval during a calendar shift.

## Engineering contract

`resolveComparisonWindows(timeRange, mode, now)` returns:

- `current` and `previous`: the existing resolved time-range structure, with exact boundaries and reporting calendar.
- `mode`: `previous_period` or `previous_year`.
- `alignment`: `calendar_progress`, `calendar_anniversary`, `calendar_days` or `elapsed_time`.
- `clamped`: whether a shorter calendar interval or constrained anniversary changed the requested baseline endpoint.

The implementation reuses the pinned Temporal dependency and the existing time-range resolver. It introduces no service, database state or dependency. [Window planner](../packages/schema/src/comparison-windows.ts) and [independent expected-boundary tests](../tests/comparison-windows.test.ts) define the implemented behavior.

`resolveQueryComparison(spec, now)` additionally handles custom baselines. The service freezes both windows with one clock reading before dispatching to an adapter. Native SQL and the extracted SQLAlchemy compiler reuse the existing aggregate, ratio and calculation paths; there is no additional query service or JavaScript result-merging engine.

Metadata v14 adds time-series alignment and accepts earlier supported versions. v13 introduced scalar/group comparisons. A timeAlignment field in a v13-or-earlier envelope is rejected; an ordinary comparison in v12 or earlier is also rejected. Comparison-only fields participate in dependency checks. See [real query integration tests](../tests/comparison-query.test.ts), [browser acceptance](../tests/browser/embedded.spec.mjs) and [installed CLI verification](../scripts/verify-distribution.mjs).

Remaining work includes viewer-controlled comparison windows, automatic date filling and alternative alignment policies such as matching weekdays. These remain unchecked in the [development plan](ANALYTICS_DEVELOPMENT_PLAN.md).
