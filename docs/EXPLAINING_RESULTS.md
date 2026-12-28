# Explain a number without leaving the dashboard

When a customer asks why a chart says $2,600 while the invoice says $4,000, start with the selected point. In the [orders example](AGENT_EMBEDDING.md), US contributes $2,600 and GB contributes the other $1,400. Compare the scope, period and unit before changing a formula.

An embedded dashboard should answer more than “what is the number?” A viewer may need to know which metric definition it uses, which selection produced it, and whether the displayed timestamp means the source data has refreshed.

## Enable explanations on a chart

Add `"showExplanation": true` to a saved chart. The renderer then requests explanation metadata through its ordinary chart query and offers **Explain this result**. No extra service or privileged browser credential is needed.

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

## Inspect a single data point

Use matching service, SDK and CLI versions. Enable explanations only for customers allowed to see metric definitions.

| Capability                                                      | 0.7.0 | 0.8.1                   |
| --------------------------------------------------------------- | ----- | ----------------------- |
| Explain the chart and collect query outcomes                    | Yes   | Yes                     |
| Select a current or previous point and inspect its dependencies | No    | Yes                     |
| Look up the saved definition and release by request ID          | No    | Scoped author           |
| Verify the same point on an immutable snapshot                  | No    | Original viewer session |

[Upgrade all components together](UPGRADE.md). Keep the chart-level view on older deployments. A request ID alone grants no access.

Suppose a buyer asks why March 10 shows $120 while March 9 shows $100. Open **Explain this result**, choose the metric and row, then select **Previous**. Check the currency, the period's exclusive end, the dashboard filters and the formula. Switch to **Current** to compare the same selection. React and iframe dashboards read both amounts from the result already on screen. Selecting a point does not run a second query.

For a custom renderer, pair the selected row with the metric ID. Read the previous column from `result.comparison.fields[id].previous` and the interval from `result.comparison.previous`. Use the original metric's format for both values. The edges of `explanation.lineage` go from each output to its inputs. Saved measures follow the semantic view version. Inline expressions and windows follow the dashboard version. A version identifies a definition. It cannot tell you when an order or refund changed.

### Investigate a changed total

Ask for the **Query reference** and the selected point. Keep the customer's session token in their browser. On your backend, use a service credential scoped to the source connection with `datasets:read`, `dashboards:read`, `queries:execute` and `releases:read`.

```sh
flashboard query trace REQUEST_ID
```

The SDK method is `client.getChartTrace(requestId)`. HTTP clients use `GET /api/query/traces/{requestId}`. Compare the returned dataset, metric version, formula, release and timing. For example, a change from `SUM(gross)` to `SUM(net)` explains a move from $1,200 to $1,130 when the ledger contains $70 in settled refunds. Check that amount against the ledger independently. A rollback restores the old formula under a new version.

The template includes metric expressions, dimensions and statement fingerprints where the driver supports capture. It omits SQL, bound values, tokens and result rows. A null release means the active model revision could not be linked to a publication. For a failing author query use [private diagnostics](QUERY_RUNTIME.md#diagnose-an-author-query).

Look up a reference promptly. The service holds up to 256 traces in memory for up to 15 minutes. Restart, eviction, private previews and templates over 32 KiB can leave no trace. The [operations journal](QUERY_RUNTIME.md#collect-operations) can retain the outcome across restarts, without a replayable query.

### Verify the original result

**Verify by rerunning query** consumes another query against the same session. With the SDK, pass the original options and filters again.

```js
const first = await viewer.queryChart(id, chart, filters, { explain: true });
const execution = first.explanation?.execution;
if (execution?.replay === "available") {
  const checked = await viewer.queryChart(id, chart, filters, {
    explain: true,
    replayOf: execution.requestId,
  });
  console.log(checked.explanation.execution.replay);
}
```

Only a sealed, read-only local SQLite or DuckDB file up to 16 MiB with no journal or WAL is eligible. Keep it immutable during use. A live database without a verifiable snapshot still supports explanations. An exact replay requires the same authorized session, definition, selection, snapshot, resolved intervals and returned page. It verifies the visible result and cannot restore an earlier database.

| What happened                           | What to do                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| Source changed or snapshot missing      | Read the new result separately. Keep the original value marked unverified.      |
| Definition changed or reference expired | Refresh the chart. Compare model versions and releases.                         |
| Selection, interval or result changed   | Restore the selection and check whether a rolling period advanced.              |
| Session expired or access revoked       | Return to the host application for authorization. A reference grants no access. |

## Check it with your own model

Choose a metric with a known formula and a tenant whose expected result you can calculate independently. Enable explanations, filter the chart, inspect its dependencies, drill to source rows, renew the session, and compare the CSV. Confirm the query reference changes on renewal while the selection stays the same. Try the same request against a chart with explanations disabled and an expired/revoked session.

The panel stops at registered datasets. It cannot infer physical SQL lineage, query plans or source freshness. Authors can inspect [past definitions](ASSET_HISTORY.md), [failed or canceled queries](QUERY_RUNTIME.md) and [release rollback](RELEASE_WORKFLOW.md) through separate, permissioned tools.
