# Render an approved metric with your own chart library

Use version 0.3.3 of the server, client, schema and React package. Your application owns the layout, authenticated session endpoint and chart library.

## Pick the right access boundary

Use a saved chart when you need its exact fixed filters. A headless grant permits new aggregations over the **semantic view**. It preserves the view's conditions, signed row filters and SQL identity parameters. Chart-only filters, limits and selected market do not restrict this separate query surface. Do not grant this scope if a chart-only condition is required for confidentiality. Use a tenant policy or a restricted model.

The example needs one existing semantic view with a `revenue` metric, a `market` dimension and a filterable `occurred_at` timestamp. Set its reporting calendar to UTC with a day grain. Save a dashboard using that view. The schema supports one explicitly authorized view per dashboard. Replace the IDs with saved IDs from your installation.

```js
const permissions = {
  filters: true,
  comparison: true,
  explain: true,
  analytics: {
    viewId,
    metrics: ["revenue"],
    dimensions: ["market"],
    filters: ["market", "occurred_at"],
    grains: ["day"],
  },
};
```

Include these permissions in the saved dashboard and the session issued by your backend. A grant can narrow the author's choices. Choose each permission after checking the current login. Keep the session's tenant policy, identity bindings, exact application origin, per-login access key and quota key. An omitted analytics grant disables the API. Omitted booleans in an explicit policy disable those operations, including raw details and built-in downloads.

## Read a metric in plain JavaScript

```js
import { createClient } from "@flash_board/client";

const client = createClient({ baseUrl, token: session.token });
const scope = await client.analyticsCatalog(dashboardId);
const controller = new AbortController();
const result = await client.queryAnalytics(
  dashboardId,
  {
    viewId: scope.viewId,
    metrics: ["revenue"],
    filters: [{ field: "market", op: "eq", value: "US" }],
    range: { kind: "absolute", start: "2026-03-10", end: "2026-03-11" },
    baseline: { kind: "absolute", start: "2026-02-10", end: "2026-02-11" },
    explain: true,
  },
  { signal: controller.signal },
);
```

On the [comparison fixture](../../tests/fixture.sql), the first row has revenue 120, previous revenue 100, change 20 and change rate 0.20. End dates are exclusive. Format the rate as 20% and preserve nulls. Read the generated output names from `result.comparison.fields.revenue`. Request a permitted dimension for grouped results, or a permitted grain for a `period` column. Ordering must use selected outputs. A date range requires the reporting field in the filter grant.

## Run the React example

```sh
npm install @flash_board/client@0.3.3 @flash_board/react@0.3.3 react@19 react-dom@19 echarts@6.1.0
```

Copy [Panel.tsx](Panel.tsx) into a React 19 project with the matching FlashBoard packages and install ECharts from this example's package manifest. Pass `baseUrl`, `dashboardId`, `viewId` and the short-lived `token` as props. Use a stable login identifier as the React key. Refresh the token after authenticating on your server and unmount on logout. Replace the date constants for your dataset. For an all-time total pass `comparison={false}`. With the sales fixture, the total is 5400. Select US for 3000 or CN for 2400, then choose **All markets** to return to 5400.

`useMetric` reads one total. `useAnalyticsQuery` reads the market breakdown. Selecting a market refreshes only the total. Switching between the SVG chart and the table reuses the current result. The example's drill selects a market for closer inspection. For source orders use an authorized saved-chart detail path. The headless query cannot request raw rows.

From this repository, follow [test setup](../../docs/TESTING.md) and run the following with a dedicated fixture database and SQL compiler.

```sh
npm ci --prefix examples/analytics --ignore-scripts
npm run build
node --test tests/analytics-scope.test.mjs
BROWSER_ECHARTS=1 npm run test:browser -- --grep G07
```

A missing grant returns `ANALYTICS_DENIED`. An invalid request shape returns `INVALID_ANALYTICS_QUERY`. Refresh the catalog after a policy change. A quota rejection should back off and reuse the same trusted identity.
