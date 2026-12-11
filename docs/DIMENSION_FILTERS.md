# Connect charts with a shared market filter

Development source only: public npm and container **0.1.3 does not include explicit dimension mappings**. Upgrade the service, CLI and renderer together and back up metadata before moving to format v18.

Your revenue dataset might call a market `country`, while your sales target dataset calls it `region`. A viewer should be able to select **US** once and see both charts update. Declare that relationship on the dashboard; neither the viewer nor the renderer needs to know how to rewrite a query.

## Map one control to two charts

Start with two saved datasets: one exposing `country` and `amount`, another exposing `region` and `target`. Both should also expose whatever source fields your signed row policy requires. Use their actual IDs in this complete dashboard definition:

```json
{
  "title": "Revenue and targets",
  "filters": [
    {
      "field": "market",
      "label": "Market",
      "type": "text",
      "targets": [
        { "chartId": "revenue", "field": "country" },
        { "chartId": "target", "field": "region" }
      ]
    }
  ],
  "charts": [
    {
      "id": "revenue",
      "title": "Revenue by market",
      "type": "bar",
      "x": "country",
      "y": "revenue",
      "query": {
        "datasetId": "SALES_DATASET_ID",
        "dimensions": ["country"],
        "metrics": [{ "op": "sum", "field": "amount", "as": "revenue" }]
      }
    },
    {
      "id": "target",
      "title": "Sales target",
      "type": "metric",
      "query": {
        "datasetId": "TARGETS_DATASET_ID",
        "metrics": [{ "op": "sum", "field": "target", "as": "target" }]
      }
    }
  ]
}
```

Save it as `dashboard.json`, replace the dataset IDs, then run:

```bash
flashboard dashboard validate dashboard.json
flashboard dashboard create dashboard.json
```

The outer `field: "market"` is the **control key**, not a physical column. Each target selects one chart and its registered dataset field. Saved semantic charts can use only dimensions declared filterable in their semantic view. Chart IDs must exist; targets cannot repeat the same chart. Control keys must be unique. A source dimension can drive only one equality/substring control, so a chart click never has to guess which control to update.

Omit `targets` only when every chart should receive the same field name. This preserves existing dashboards. An explicit target list must contain at least one chart; a chart absent from it remains unchanged.

## Try the interaction inside your application

Embed the dashboard using the [iframe guide](EMBEDDING.md) or [React guide](reference/REACT.md). Type `US` in **Market**, or click the US bar. Keyboard users can focus the bar and press Enter or Space. Both actions select the logical market control, so the revenue query filters `country` and the target query filters `region`.

Click selection works for exposed dimension values and controls using `eq` (the default) or `contains`. The latter retains substring matching; use `eq` for exact categories. Metric aliases, date buckets, NULL and empty values do not create a category selection. Numeric controls convert the selected value to a number. Range controls (`gte`, `lte`) remain editable inputs and are not click targets.

Only affected charts re-query and reset their pagination. **Clear filters** removes viewer dimension selections. It never clears fixed query filters, semantic conditions, SQL identity parameters or signed row restrictions. Date controls have their own reset behavior.

A renewed session for the same dashboard preserves selections. Switching dashboards or changing the control definitions resets them; late responses from earlier selections or credentials cannot replace current results. CSV downloads reflect the displayed scoped result, including the selected market and ordinary result limits.

## Drive the same selection from your agent or backend

Save this as `market.json`:

```json
[{ "field": "market", "op": "eq", "value": "US" }]
```

With an authorized credential, or a scoped embed token and its allowed renderer origin:

```bash
flashboard chart query DASHBOARD_ID revenue market.json
flashboard chart query DASHBOARD_ID target market.json
flashboard chart export DASHBOARD_ID target target.csv market.json
```

The SDK uses the same logical selections:

```ts
const filters = [{ field: "market", op: "eq" as const, value: "US" }];
const result = await client.queryChart(dashboardId, "target", filters);
const csv = await client.exportChart(dashboardId, "target", filters);
```

Do not send `region` or `country` as selection keys unless they are declared controls. Unknown keys return `INVALID_FILTER`, even for a chart the selection would not target. A known control with no binding to the requested chart contributes no viewer restriction. Existing API filter operators remain available; the control's `op` determines the renderer's input behavior, not authorization.

React `onFilterChange(filters)` reports logical keys, once per effective selection change. Reuse those keys when querying another chart. Iframe messages continue to report chart loading/success/error without exposing selected values or source fields; completion notifications are not permission evidence.

## Keep business meaning and permissions explicit

Mapping names does not translate values. Only map `country` to `region` if both use the same identifiers and meaning; ISO `US` will not automatically match `United States`. Normalize mismatched values in the dataset or SQL view before declaring a shared control. This feature adds no join or cross-database execution: each chart runs against its own authorized dataset.

Signed row filters always address actual exposed dataset fields and are applied separately from viewer mappings. If your datasets require different identity fields, use the supported per-dataset SQL identity parameters or normalize the exposed policy field. A mapping is not a substitute for a tenant policy.

Before embedding, verify all-chart totals, a known market's independent expected totals, another tenant's exclusion, clearing, renewal and CSV. Also include an intentionally unmapped chart: changing Market must not change its result or issue another query. Run these checks with the host-issued session, not just an administrator credential.
