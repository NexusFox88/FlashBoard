# Let viewers choose comparison periods

March earned $3,100 and February earned $2,800 in a 28-day February. That is a 10.7% increase in monthly revenue and exactly $100 per day in both months. Decide which question your chart answers and name the period and unit in the label.

A saved revenue chart can compare March with February. Add a comparison control when your users need to switch to last year, choose a different reporting month, or compare two custom periods inside your application. The control uses the existing iframe/React date-selection workflow; it does not expose SQL or an unrestricted query endpoint.

## Declare which charts can change

First create a chart with a saved `query.comparison`, using the [comparison tutorial](COMPARISON_WINDOWS.md). Add this to the dashboard definition, replacing `revenue` with that chart's ID:

```json
{
  "dateFilters": [
    {
      "id": "revenue_period",
      "label": "Revenue period",
      "defaultRange": { "kind": "relative", "unit": "month", "count": 1 },
      "comparison": { "baseline": "previous_period" },
      "targets": [
        { "chartId": "revenue", "field": "occurred_at", "type": "timestamp" }
      ]
    }
  ]
}
```

This is a dashboard fragment, not a complete dashboard. Save the complete definition as `dashboard.json`, then validate and update it using the existing dashboard commands. The current default selects the previous complete month; its baseline is the complete month before that. `previous_year` and a custom date-range specification are also valid default baselines.

Every target must already have a comparison on the same field and source type. Omit timezone and week start on control targets to inherit the saved comparison and semantic calendar. If supplied, they must match the saved query declaration (UTC/Monday when undeclared); selecting dates never changes that calendar. A chart can have only one comparison control; the same control may target several charts with different registered time fields. A comparison control requires `defaultRange`, and its default selection replaces the targeted chart's comparison dates. Keep the original chart comparison aligned with those defaults so the saved definition is easy to understand.

The control changes only the current range and baseline. It retains the saved comparison's positional alignment, metrics, dimensions, calendar and policies. A target that lacks a comparison, duplicates another comparison control or uses a different field/type is rejected during dashboard validation and metadata loading.

## Use the embedded control

The renderer adds a reporting-period selector and a **Compare with** selector. Viewers can choose the previous period, previous year or custom comparison dates. Both date ends are exclusive. Current-period presets use the same reporting-calendar rules as [date controls](DATE_CONTROLS.md).

Edits remain drafts until **Apply dates**. Applying submits the current range and baseline together, so a chart does not briefly display one new period against an old one. **Reset dates** restores the author's defaults. Comparison controls have no “All available dates” option: a comparison always needs a defined current window and baseline.

The chart displays the exact resolved windows returned by the service. Read those boundaries when comparing partial months, leap years or daylight-saving periods. The existing [comparison rules](COMPARISON_WINDOWS.md) still determine prior-period alignment and clamping; the control does not invent another calendar algorithm.

## Query and export through the CLI or SDK

Save this as `selection.json`:

```json
{
  "dateFilters": {
    "revenue_period": {
      "kind": "comparison",
      "range": {
        "kind": "absolute",
        "start": "2026-02-01",
        "end": "2026-03-01"
      },
      "baseline": {
        "kind": "absolute",
        "start": "2026-03-01",
        "end": "2026-04-01"
      }
    }
  }
}
```

With an authorized client credential or a scoped embed session and allowed origin:

```bash
flashboard chart query DASHBOARD_ID revenue selection.json
flashboard chart export DASHBOARD_ID revenue comparison.csv selection.json
```

The SDK accepts the same object as the options argument:

```ts
const options = {
  dateFilters: {
    revenue_period: {
      kind: "comparison" as const,
      range: {
        kind: "absolute" as const,
        start: "2026-02-01",
        end: "2026-03-01",
      },
      baseline: "previous_year" as const,
    },
  },
};
const result = await client.queryChart(dashboardId, "revenue", [], options);
const csv = await client.exportChart(dashboardId, "revenue", [], options);
```

Omitting the control key uses its defaults. `null` or an ordinary date range is invalid for a comparison control. A comparison selection is invalid for an ordinary date control. Unknown IDs return `INVALID_DATE_FILTER`. Viewers still cannot submit `comparison`, field names, query definitions or identity parameters at the chart endpoint.

## Keep authorization separate from the reporting window

Changing `comparison.range` does not remove `query.timeRange`, additional fixed ranges, semantic conditions, ordinary viewer date filters, SQL identity bindings or signed row restrictions. All remain intersections over both periods. For example, a fixed March-only restriction with a selected February current period returns no February data, while a March baseline can still have values. Do not remove a policy to make a comparison appear complete.

If the intention is an editable reporting window, put that window in the declared comparison control. Keep a fixed `timeRange` only when it is an intentional additional limit. This is different from an ordinary date control, which only adds a source restriction.

Only targeted charts re-query when this control changes. Same-dashboard session renewal preserves the applied selection; switching dashboards or changing the control definition restores the new defaults. Late results from an earlier selection are discarded. CSV uses the same applied selection, with existing row limits and safe spreadsheet escaping. A new query/export re-evaluates relative windows at its service cutoff; renewal does not freeze database contents.

React's existing `onDateFilterChange` callback now includes the comparison selection object. The generated iframe host receives the existing `calendar` changed notification with an active control count, followed separately by chart-query notifications. It receives no dates, baseline, filters, results or credentials through the notification channel. Reuse the standard generated host; no extra cross-window protocol is needed.

Real execution tests cover native PostgreSQL/DuckDB/SQLite and extracted PostgreSQL/DuckDB, including reversed custom periods, prior-year values, fixed-range intersections, semantic formats, signed tenant scope, invalid selections, metadata downgrade rejection and CSV. Real Chromium checks cover desktop/narrow controls, draft/apply/reset, unmapped charts, host notification, filtering, renewal and export. Other calendar engines remain subject to their declared capabilities.
