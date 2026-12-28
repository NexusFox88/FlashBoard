# Discover the metrics a viewer can query

Build a field picker from the current viewer's catalog. A new login can change the available fields even when the dashboard URL stays the same. Remove the old rows and field choices before loading the next customer's catalog.

## Request

FlashBoard 0.8.1 accepts `POST /api/dashboards/{id}/analytics/catalog` with a JSON body of `{}`. Send the viewer bearer token and the exact permitted browser origin. The dashboard and the [viewer grant](create-embed-session.md) must both allow headless analytics on this view. Keep the issuer credential on the server.

```ts
import { createViewerClient } from "@flash_board/client/viewer";

export async function fields(
  {
    baseUrl,
    token,
    dashboardId,
  }: {
    baseUrl: string;
    token: string;
    dashboardId: string;
  },
  signal?: AbortSignal,
) {
  const viewer = createViewerClient({ baseUrl, token });
  const catalog = await viewer.analyticsCatalog(dashboardId, { signal });
  return {
    view: catalog.viewId,
    metrics: catalog.metrics.map((metric) => metric.id),
    dimensions: catalog.dimensions,
    filters: catalog.filters,
  };
}
```

Install [@flash_board/client](https://www.npmjs.com/package/@flash_board/client) at 0.8.1. Browsers send Origin automatically. The [Node example](../../examples/next-postgres/http/client.mjs) sets it explicitly for a server-side test.

## Response

For Ada in the Next.js example, the function above returns the provisioned view ID, one metric (`revenue`), a dimension (`country`) and a permitted filter (`country`). The catalog contains field descriptions, not customer rows. Use those IDs in [queryAnalytics](../QUERY_ANALYTICS.md) and keep any time grain within the grant. Never use a chart's display filter as a tenant policy.

### Build the menu from the wire format

In the sample, the issuer sets `permissions.analytics` from the approved view and field IDs, plus `permissions.filters: true`. The HTTP response below shows the corresponding catalog, with a placeholder view ID. The helper above maps `viewId` to `view` and reduces the metric objects to IDs.

```json
{
  "viewId": "11111111-1111-4111-8111-111111111111",
  "metrics": [{ "id": "revenue", "kind": "aggregate", "label": "Revenue" }],
  "dimensions": ["country"],
  "filters": ["country"],
  "grains": []
}
```

Offer **Revenue** as the measure and **country** as both a grouping and a filter. Hide the time-grain selector because `grains` is empty. Submit `revenue` as the metric ID. A localized label such as “Sales” is only display text. Repeat discovery after a grant changes, even when the dashboard ID stays the same.

## Failure and renewal

On a 401 or 403, clear the result. A [cross-origin failure](allowed-origins.md) may surface as SDK status `0` even when the server rejected a revoked grant. Ask your backend to check membership again. An expired or revoked session should never fall back to an author token. A valid grant can still omit a field. Disable that choice instead of guessing an ID. Abort a pending request on unmount and discard late responses if the login changed. Retry a transient network failure only for the same active session.

[Run the HTTP example](viewer-http.md) to see the catalog succeed, then return 403 with the same token after revocation.
