# Comparison window rules

Implementation in progress. The shared schema package now resolves comparison windows; the query API, chart renderer, difference/change-rate outputs and CSV integration are still being implemented. Public 0.1.3 does not include these helpers. Do not add a `comparison` key to a query yet: the current query contract rejects it.

Two periods need explicit boundaries before their numbers can be compared. Both windows use the same reporting field, date/timestamp type, timezone and week start. The planner reads the supplied service time once. It neither queries a database nor removes a saved filter or tenant restriction.

## Choose the baseline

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

The next integration reuses the existing conditional aggregates and derived calculations in the native compiler and extracted SQLAlchemy compiler. It must keep both periods under the same signed identity and fixed restrictions, distinguish missing/NULL/zero, handle zero baselines explicitly, align grouped and time-series results, and preserve the result in iframe, React and CSV. Those are outstanding acceptance requirements, not capabilities established by the window-planning tests.
