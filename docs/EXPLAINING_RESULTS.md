# Explain a number without leaving the dashboard

Development source only: public npm and container **0.1.3 do not include chart explanations**. Use matching development service and renderer packages. Saving the opt-in setting requires metadata format 21.

An embedded dashboard should answer more than “what is the number?” A viewer may need to know which metric definition it uses, which selection produced it, and whether the displayed timestamp means the source data has refreshed.

## Enable explanations on a chart

Add `"showExplanation": true` to a saved chart. The development renderer then requests explanation metadata through its ordinary chart query and offers **Explain this result**. No extra service or privileged browser credential is needed.

Enabling this setting publishes the registered dataset name/version, semantic view name/version, and the selected metric definitions and their supporting dependencies to authorized viewers. Definitions include labels, descriptions, aggregation field aliases and formulas. Review these as viewer-facing content before enabling the setting. An unrelated metric in the same model is excluded.

For a named average-order metric, viewers can see its revenue and order-count dependencies and the formula **Revenue ÷ Orders**. A conditional metric is identified as conditional. Its condition values are withheld, so use the metric's public description to explain the business meaning, such as “Completed orders, excluding refunds.”

A service credential needs both `dashboards:write` and `datasets:read` to publish a chart with explanations enabled, within its allowed connections. Ordinary dashboard edits without explanations retain the existing write scope.

Disabling the setting, or omitting it, prevents explanation output even if a caller requests it. Updating the saved dashboard follows the existing revision and embed-session invalidation rules.

## Read the panel

- **Source** identifies the registered dataset and optional metric model versions used by the query. It distinguishes table, joined and SQL datasets. This is an asset dependency path, not inferred physical lineage through arbitrary SQL.
- **Metric definitions** show the selected metrics and supporting calculations. Running sums and moving averages describe their calculation window. Fixed metric conditions are identified without publishing their values.
- **Current selection** lists viewer dimension filters and drill values. Date annotations use the service's resolved intervals; comparison windows retain both periods. Fixed source conditions and application restrictions remain in force.
- **Query completed** is when the service finished this query path. **Service query time** measures the service operation, including its execution and audit work; it is not an isolated database-engine timer or an HTTP queue-time measurement.
- **Source updated** is **Unknown**. The service currently has no authoritative source refresh timestamp, and never substitutes query time or metadata modification time for data freshness.
- **Query reference** identifies the request in the existing administrator audit log. The panel also reports result bounds and the current offset.

SQL text, physical schema/table names, connection names and credentials, identity parameters, signed row policies, private semantic view descriptions and unrelated metric definitions are excluded. Viewer-entered filter and drill values are included because they describe the viewer's own selection. SQL parameters are not echoed. The panel is therefore a permitted explanation, not a dump of the full execution context.

## Use the same metadata from an agent

Save an options file, for example `explanation.json`:

```json
{
  "explain": true,
  "filters": [{ "field": "country", "op": "eq", "value": "US" }]
}
```

```bash
flashboard chart query DASHBOARD_ID CHART_ID explanation.json
```

The response has the ordinary rows and optional `explanation`. The typed client accepts `queryChart(id, chartId, filters, {explain: true})`. Add `drill`, `dateFilters` and `page` to describe the same selection shown in an embed. The source, metric graph and execution metadata travel with the successful result; no second query can race against the explanation.

The renderer requests this metadata only for opted-in charts. Opening and closing the panel does not run another query. Filtering and session renewal refresh the explanation with the new successful result and request reference. A loading or failed result does not retain an old explanation. Source-row drill results explain the source and selection instead of pretending that individual records are aggregate metrics.

CSV remains a data export: it contains the currently authorized columns and rows, without extra explanation, policy or credential records. Explanation access does not authorize model editing, SQL preview, dataset listing or audit-log access; those retain their existing author/administrator scopes.

## Check it with your own model

Choose a metric with a known formula and a tenant whose expected result you can calculate independently. Enable explanations, filter the chart, inspect its dependencies, drill to source rows, renew the session, and compare the CSV. Confirm the query reference changes on renewal while the selection stays the same. Try the same request against a chart with explanations disabled and an expired/revoked session.

This increment does not provide a query-plan viewer, physical SQL lineage, source freshness monitoring, historical asset contents, failure/cancellation timelines or published-version rollback. Those remain separate parts of the analytics plan.
