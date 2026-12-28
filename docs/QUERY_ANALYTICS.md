# Use one query for ECharts, Recharts and a React table

Call `client.queryAnalytics(dashboardId, input, { signal })` once per authorized selection. Store the returned rows in the parent component. Pass the same rows to ECharts, Recharts or the table. A view toggle changes React state only. A different customer, filter, grouping or metric requires a fresh result.

## Request revenue by country

Install `@flash_board/client` and supply a [viewer session](embed/create-embed-session.md) with an analytics grant. The dashboard and the session must both allow this view, metric and dimension. For an interactive field picker, read the [viewer catalog](embed/analytics-catalog.md) first. The sample uses a fixed view ID and a fixed selection.

```js
import { createViewerClient } from "@flash_board/client/viewer";

export async function loadRevenue(viewer, signal) {
  const client = createViewerClient({
    baseUrl: viewer.baseUrl,
    token: viewer.token,
  });
  const { viewId, metrics, dimensions } = await client.analyticsCatalog(
    viewer.dashboardId,
    { signal },
  );
  if (
    viewId !== viewer.viewId ||
    !metrics.some((m) => m.id === "revenue") ||
    !dimensions.includes("country")
  )
    throw Error("Breakdown unavailable");
  const { rows, columns, truncated } = await client.queryAnalytics(
    viewer.dashboardId,
    {
      viewId: viewer.viewId,
      metrics: ["revenue"],
      dimensions: ["country"],
      orderBy: [{ field: "country", direction: "asc" }],
    },
    { signal },
  );
  if (truncated || !["country", "revenue"].every((k) => columns.includes(k))) {
    throw Error("Incomplete breakdown");
  }
  return rows.map((r) => ({
    name: r.country,
    value: r.revenue == null ? null : Number(r.revenue),
  }));
}
```

The SDK sends `POST /api/dashboards/{id}/analytics/query`. The example returns GB with 1,400 and US with 2,600 for Acme. Ben belongs to a different tenant. His US value is 5,200. Keep tenant restrictions in the signed policy. Filtering the returned array cannot enforce access.

## Render without fetching again

[Run the three-view app](../examples/next-postgres/README.md) with `?view=headless`. The [React component](../examples/next-postgres/app/RevenueViews.tsx) only receives rows and labels. Switch libraries, open the table, then return to the chart. The counter should remain at one. Changing the server filter to US increments it to two. Discard the old rows on identity or scope change. Use a new request for any change of metric, dimension or time grain.

For the two-view version, use the following registry item.

In a React app with shadcn configured, install the component and ECharts 6. You can also copy [the chart](../examples/next-postgres/app/result-switch.tsx) and [the table switch](../examples/next-postgres/app/result-view.tsx) into the same directory and install `echarts@6.0.0`.

```sh
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/result-switch.json
```

Use one row per category. A missing value (`null`) leaves a blank cell. Zero displays as 0. The SVG chart resizes with its container and releases its instance when you switch to the table. If you pass a formatter, declare it inside a client component.

```tsx
import { ResultSwitch } from "@/components/result-switch";

export function Revenue({
  rows,
}: {
  rows: { name: string; value: number | null }[];
}) {
  return (
    <ResultSwitch
      rows={rows}
      label="Revenue by country"
      dimension="Country"
      metric="Revenue"
    />
  );
}
```

Call the loader when the selection changes. Cancel pending requests, clear old rows and ignore late results on logout or account changes. The [sample page](../examples/next-postgres/app/page.jsx) serializes account switches and unmounts the old view before requesting fresh credentials. Avoid sharing a result cache across sessions.

## Verify the database count

[Download the project](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz), extract it and run `npm ci`, `npx playwright install chromium` and `npm test` with Node.js 22.20+ and Docker Compose. To explore manually run `npm start` and append `?view=headless` to the printed URL. The default page also mounts a separate iframe.

| Action in headless mode                      | Additional analytics POSTs | Additional PostgreSQL revenue aggregates |
| -------------------------------------------- | -------------------------: | ---------------------------------------: |
| Load Acme                                    |                          1 |                                        1 |
| Cycle ECharts → Recharts → table three times |                          0 |                                        0 |
| Filter Acme to US                            |                          1 |                                        1 |
| Switch to Beta (all markets)                 |                          1 |                                        1 |

Select US by adding `filters: [{ field: "country", op: "eq", value: "US" }]` to the query input. Acme sees 2,600. The independent iframe keeps its all-market total of 4,000. Switching to Beta clears the selection and shows 9,000.

The [test runner](../examples/next-postgres/run.mjs) reads the difference in `pg_stat_statements.calls` for the fixture reporting role and statements containing both `orders` and `SUM(`. It excludes metadata reads and runs in a fresh isolated database. Concurrent queries by another app on the same role could change the count. The test does not enable statistics on your database.

### Reproduce the counter

[Step through the four transitions](https://nexusfox88.github.io/FlashBoard/learn/react-echarts-table/) or run this read in the isolated project database as the operator before and after each action.

```sql
SELECT COALESCE(SUM(calls), 0)
FROM pg_stat_statements
WHERE userid = 'reporter'::regrole
  AND query ILIKE '%orders%'
  AND query ILIKE '%sum(%';
```

Subtract adjacent readings. For a baseline of 12, readings of 13, 13, 14 and 15 mean one initial aggregate, zero on view change, one for the US filter and one for the new account. The baseline can already include the fixture's independent control query. If the second reading increases, inspect the Network panel for another analytics request before debugging the SQL. Use the isolated headless path so the frame cannot contribute a second set of queries.

If a metric returns 403, compare the viewer catalog with the signed grant. For a fixed breakdown, [query a saved chart](embed/query-chart.md) instead. [Explore the headless example](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/) or [embed one React chart](reference/REACT.md).
