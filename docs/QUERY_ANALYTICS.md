# Use one query for ECharts and a React table

Call `client.queryAnalytics(dashboardId, input, { signal })` once per authorized selection. Store the returned rows in the parent component. Pass the same rows to ECharts or the table. A view toggle changes React state only. A different customer, filter, grouping or metric requires a fresh result.

## Request revenue by country

Install `@flash_board/client` and supply a [viewer session](embed/create-embed-session.md) with an analytics grant. The dashboard and the session must both allow this view, metric and dimension. For an interactive field picker, read `client.analyticsCatalog(dashboardId)` first. The sample uses a fixed view ID and a fixed selection.

```js
import { createClient } from "@flash_board/client";

export async function loadRevenue(viewer, signal) {
  const client = createClient({ baseUrl: viewer.baseUrl, token: viewer.token });
  const { rows } = await client.queryAnalytics(
    viewer.dashboardId,
    {
      viewId: viewer.viewId,
      metrics: ["revenue"],
      dimensions: ["country"],
      orderBy: [{ field: "country", direction: "asc" }],
    },
    { signal },
  );
  return rows.map((r) => ({ name: r.country, value: Number(r.revenue) }));
}
```

The SDK sends `POST /api/dashboards/{id}/analytics/query`. The example returns GB with 1,400 and US with 2,600 for Acme. Ben belongs to a different tenant. His US value is 5,200. Keep tenant restrictions in the signed policy. Filtering the returned array cannot enforce access.

## Render without fetching again

Copy [ResultSwitch.jsx](../examples/next-postgres/app/ResultSwitch.jsx) into a React project with ECharts 6. It accepts unique category names and finite numeric values. The chart uses SVG, resizes with its container and disposes its instance when the table mounts.

```jsx
<ResultSwitch
  rows={rows}
  label="Revenue by country"
  dimension="Country"
  metric="Revenue"
  format={(value) => "$" + value.toLocaleString("en-US")}
/>
```

Call the loader when the selection changes. Cancel pending requests, clear old rows and ignore late results on logout or account changes. The [sample page](../examples/next-postgres/app/page.jsx) serializes account switches and unmounts the old view before requesting fresh credentials. Avoid sharing a result cache across sessions.

## Verify the database count

[Download the project](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz), extract it and run `npm ci`, `npx playwright install chromium` and `npm test` with Node.js 22.20+ and Docker Compose. To explore manually run `npm start` and append `?view=headless` to the printed URL. The default page also mounts a separate iframe.

| Action in headless mode                  | Additional analytics POSTs | Additional PostgreSQL revenue aggregates |
| ---------------------------------------- | -------------------------: | ---------------------------------------: |
| Load Acme                                |                          1 |                                        1 |
| Switch chart → table → chart three times |                          0 |                                        0 |
| Switch to Beta                           |                          1 |                                        1 |

The [test runner](../examples/next-postgres/run.mjs) reads the difference in `pg_stat_statements.calls` for the fixture reporting role and statements containing both `orders` and `SUM(`. It excludes metadata reads and runs in a fresh isolated database. Concurrent queries by another app on the same role could change the count. The test does not enable statistics on your database.

If a metric returns 403, compare the viewer catalog with the signed grant. For a fixed breakdown, [query a saved chart](embed/query-chart.md) instead. [Explore the headless example](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/) or [embed one React chart](reference/REACT.md).
