# Let customers choose their reporting dates

Give a trial account a date picker for order history while keeping its lifetime balance fixed. Target only the history chart. Change the range, clear it and compare both charts with their original values. A changing lifetime balance indicates a targeting mistake.

Add a date control when customers need to switch reporting periods without asking an agent to edit the dashboard. A control offers presets, custom dates, Apply and Reset. It affects only the charts named in its targets. Your saved query limits and the application's signed tenant restrictions continue to apply.

## Add a control to a dashboard

The following definition expects a registered dataset exposing `occurred_at` as a timestamp and `amount` as a measure. Replace `EVENTS_DATASET_ID` with its real ID, then run `flashboard dashboard check dashboard.json` and `flashboard dashboard create dashboard.json`. For an existing dashboard, preserve its ID and use the update command with the observed revision.

```json
{
  "title": "Revenue",
  "dateFilters": [
    {
      "id": "reporting",
      "label": "Reporting period",
      "targets": [
        {
          "chartId": "revenue",
          "field": "occurred_at",
          "type": "timestamp",
          "timezone": "America/New_York"
        }
      ],
      "defaultRange": {
        "kind": "absolute",
        "start": "2026-03-08",
        "end": "2026-03-15"
      }
    }
  ],
  "charts": [
    {
      "id": "revenue",
      "title": "Revenue by day",
      "type": "line",
      "x": "day",
      "y": "revenue",
      "query": {
        "datasetId": "EVENTS_DATASET_ID",
        "timeRange": {
          "field": "occurred_at",
          "type": "timestamp",
          "timezone": "America/New_York",
          "range": {
            "kind": "absolute",
            "start": "2026-01-01",
            "end": "2027-01-01"
          }
        },
        "timeDimensions": [
          {
            "field": "occurred_at",
            "grain": "day",
            "as": "day",
            "timezone": "America/New_York"
          }
        ],
        "metrics": [{ "field": "amount", "op": "sum", "as": "revenue" }],
        "orderBy": [{ "field": "day", "direction": "asc" }]
      }
    }
  ]
}
```

The initial selection includes March 8–14. The end date is exclusive. Customers can change or clear that selection, but this chart still includes only events from the fixed 2026 reporting year. Choosing dates entirely outside that year returns no matching data. A default selection is a starting preference, not a permission policy.

`targets` can name several charts, with a separate field and date/timestamp type for each. An orders chart might target `ordered_at`, while an invoices chart targets `invoice_date`. Use `type: "date"` for actual date-only columns. A semantic chart must target the view's declared filterable time field; omit timezone and week start to inherit its calendar. Incompatible bindings are rejected when saving and when loading metadata.

## Offer useful presets

Without a `presets` property, the control offers the previous seven complete days, week, month, quarter and year; current day/week/month/quarter/year to date; custom dates; and all available dates. Controls whose targets are all timestamps also offer the last 24 hours. Set `presets` to a list of `{id,label,range}` objects to choose your own shortcuts; an empty list leaves custom dates and all available dates.

```json
{
  "presets": [
    {
      "id": "last_month",
      "label": "Previous month",
      "range": { "kind": "relative", "unit": "month", "count": 1 }
    },
    {
      "id": "last_quarter",
      "label": "Previous quarter",
      "range": { "kind": "relative", "unit": "quarter", "count": 1 }
    }
  ]
}
```

This is a fragment of the control object. Presets are shortcuts, not an allowlist of authorized periods. Use fixed query ranges and your trusted backend's row policy for restrictions. The server never accepts a field, timezone, SQL fragment or tenant identity from a date selection.

Editing a draft does not query. Apply commits a complete valid selection; invalid or reversed dates leave the existing results intact. Reset restores the saved default, including discarding an unfinished draft. All available dates clears the optional control while retaining fixed query limits.

## Query and export the same selection from an agent

Inspect `flashboard schema chartQuery`, then save this as `selection.json`:

```json
{
  "dateFilters": {
    "reporting": {
      "kind": "absolute",
      "start": "2026-03-09",
      "end": "2026-03-15"
    }
  }
}
```

```sh
flashboard chart query DASHBOARD_ID revenue selection.json
flashboard chart export DASHBOARD_ID revenue revenue.csv selection.json
```

The optional file accepts the chart query object: `filters`, `dateFilters`, `parameters` and `page`. Legacy files containing only a filter array still work. `chart page` uses its explicit page argument. Exports still require a new file path and never overwrite an existing file.

| Selection input                                             | Meaning                                           |
| ----------------------------------------------------------- | ------------------------------------------------- |
| Control key omitted                                         | Apply its saved default, if any                   |
| `"reporting": null`                                         | Clear that optional selection                     |
| `"reporting": {"kind":"relative","unit":"month","count":1}` | Use the previous complete month                   |
| `"reporting": {"kind":"current","unit":"month"}`            | Current month to date                             |
| `"reporting": {"kind":"rolling","unit":"hour","count":24}`  | Previous 24 elapsed hours, timestamp targets only |
| An unknown control ID                                       | Reject with `INVALID_DATE_FILTER`                 |

SDK calls use the same fourth argument: `client.queryChart(id, chartId, filters, {dateFilters})` and `client.exportChart(id, chartId, filters, {dateFilters})`. Selections for known controls that do not target this chart are ignored. Each active selection adds an AND condition; it never replaces `query.timeRange`, `query.timeRanges`, semantic predicates or signed restrictions. At most five controls and ten total ranges per chart are allowed. All relative ranges in one chart execution share one service clock reading.

## Embed behavior and callbacks

iframe and React use the same control component. Changing dates resets the affected chart's table page and invalidates its earlier query result; late results cannot replace the newer selection. Unmapped charts do not re-query. Same-dashboard session renewal retains applied dates, clear state and open data details. Switching dashboards or changing the control definitions starts from the new defaults. A full page reload does not persist viewer selections.

React's `onDateFilterChange(values)` reports the effective map, including saved defaults and explicit nulls. It is separate from the existing ordinary `onFilterChange(filters)` callback. Use it to synchronize your application's display state; it does not alter authorization or create a controlled-props API.

The generated iframe observer also recognizes `{kind:"calendar",status:"changed",dashboardId,activeCount}`. It checks the same source window, origin, session channel and increasing sequence as chart notifications. Only the count of active date controls is sent—not dates, values, rows, identity or credentials. Mapped chart completion still arrives through the existing chart event. A calendar event reports selection state, not successful query completion.

The browser CSV exports the currently displayed result. A CLI or SDK export makes a fresh authorized query using the supplied selection; a relative period may advance at a calendar boundary. Response `timeRange` and `timeRanges` identify the actual fixed and additional bounds. See [date range semantics](TIME_RANGES.md) for timestamp storage, DST, SQLite precision and backend support.

Current-period and rolling-hour selections use the service clock on each query; renewal retains the selected mode and recomputes its cutoff. Current periods on date-only fields include all of today. Rolling and instant presets require every target to be a timestamp, and incompatible selections are rejected. Filter history/undo and URL persistence remain separate work. For editable comparison periods, declare a [comparison control](COMPARISON_CONTROLS.md); ordinary date filters retain their intersection semantics. This control does not grant arbitrary queries or change which datasets the host has authorized.
