# React embedding

[Run the Recharts example](https://nexusfox88.github.io/FlashBoard/recharts-embedded-dashboard/) or [use the shadcn/ui starter](https://nexusfox88.github.io/FlashBoard/shadcn-dashboard-template/). Both render [saved chart results](../embed/query-chart.md) in your own UI.

[Embed one React chart without an iframe](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) and verify the first render sends one chart query. The downloadable example includes a SQLite database and a browser test.

[Embed one chart in a React page](https://flashboard.mintlify.app/embedding#put-one-chart-in-a-react-page) · Show a customer one saved total, trend or table in your React layout. Match your theme and run only the selected chart. Keep a separate dashboard for audiences with different access.

## Pick the component by who owns the result

| What the page needs                            | Start with                                 | What belongs in application state                      |
| ---------------------------------------------- | ------------------------------------------ | ------------------------------------------------------ |
| A complete report with saved controls          | [Embedded dashboard](../EMBEDDING.md)      | Current login and renewed grant                        |
| One saved visual inside your layout            | `Chart` from `@flash_board/react/chart`    | Chart selection and viewer lifecycle                   |
| An ECharts plot and a table over the same rows | [queryAnalytics](../QUERY_ANALYTICS.md)    | One result above both views, keyed by viewer and query |
| A chart over rows the app already owns         | [Local React components](../COMPONENTS.md) | Data, loading state and presentation                   |

Keep the previous result out of the next account's first render. A late response from the old account must be ignored even if cancellation arrives too late.

## Embed a lightweight chart

If your page owns the filters and visual design, use the 0.8.1 viewer entry. The server selects the saved query. The host picks which fields to draw. Sign a fresh viewer grant on your backend with the current dashboard ID, token and base URL. Keep that object stable until renewal and unmount the chart on logout.

```jsx
import { useMemo } from "react";
import { createViewerClient } from "@flash_board/client/viewer";
import { Chart } from "@flash_board/react/chart";
import "@flash_board/react/styles.css";

export function Markets({ grant, filters }) {
  const client = useMemo(() => createViewerClient(grant), [grant]);
  return (
    <Chart
      client={client}
      dashboardId={grant.dashboardId}
      chartId="markets"
      title="Revenue by country"
      type="bar"
      x="country"
      y="revenue"
      filters={filters}
    />
  );
}
```

Replace `markets`, `country` and `revenue` with the saved chart ID and its output columns. Expect one query on mount. To switch between a chart and a table, keep one hook from `@flash_board/react/hooks` mounted above both views and pass its result down. [See the working React, ECharts and Recharts example](https://github.com/NexusFox88/FlashBoard/blob/v0.8.1/tests/g13/compare.jsx). Use the root `@flash_board/react` components for built-in drilling, CSV controls and saved presentation.

## Match the component to the saved query

For a dashboard with a total, a breakdown and a detail table, pick the smallest surface that answers the question. Count successful chart-query POSTs separately from dashboard metadata reads. The following counts assume one mount, no retries and no filter changes.

| Surface                                          | What loads                                     | Chart queries |
| ------------------------------------------------ | ---------------------------------------------- | ------------: |
| iframe or `EmbeddedDashboard`                    | All three authorized charts                    |             3 |
| `MetricCard`                                     | The saved revenue total                        |             1 |
| `Chart`                                          | The saved country breakdown                    |             1 |
| `DataTable`                                      | The saved order rows                           |             1 |
| [JavaScript queryChart](../embed/query-chart.md) | The selected chart's rows, with no rendered UI |             1 |

An order table that exposes individual records needs detail access on the dashboard and viewer grant. Do not enable details to make a summary work. For a chart and an accessible table of the same **aggregated** rows, [reuse one result](../QUERY_ANALYTICS.md). For different permissions, publish separate dashboards. Rendering a single component does not narrow an issued grant.

## Use the built-in controls

For one saved chart, use `MetricCard`, `Chart` or `DataTable`. Import `@flash_board/react/styles.css`. Sign the exact app origin on the backend. Refresh the token and remount on login change. Check the first mount makes one chart query at both widths. Never use chart selection to restrict access.

For an iframe mounted from React, follow the [controller integration](../EMBEDDING.md#open-an-order-from-a-dashboard-row). Remove action listeners and destroy the controller in effect cleanup.

Use `EmbeddedDashboard` to render a saved dashboard inside your React tree. It uses the same scoped sessions and row restrictions as the iframe.

```sh
npm install --registry=https://registry.npmjs.org @flash_board/react@0.8.1 @flash_board/client@0.8.1 react@19 react-dom@19
```

```tsx
import { EmbeddedDashboard } from "@flash_board/react";
import "@flash_board/react/styles.css";

export function Analytics({
  session,
}: {
  session: { dashboardId: string; token: string; baseUrl: string };
}) {
  return (
    <EmbeddedDashboard
      dashboardId={session.dashboardId}
      token={session.token}
      baseUrl={session.baseUrl}
    />
  );
}
```

Import the stylesheet once at your framework’s CSS entry point. For frameworks with server and client components, render this behind a client boundary.

`session` must come from your authenticated backend after an access check. Never provide an admin token here. Unlike the iframe, React's API calls originate from your application's browser origin: include that origin in `allowedOrigins` when issuing the session.

| Prop          | Value                                                        |
| ------------- | ------------------------------------------------------------ |
| `dashboardId` | The saved dashboard authorized by the session.               |
| `baseUrl`     | Browser-reachable FlashBoard service origin, without `/api`. |
| `token`       | Short-lived scoped token issued by your backend.             |

Your host owns fetching and renewing the token. Replace the token prop after renewal; unmount the component on logout or user change. The iframe `postMessage` observer is not a React component event API.

The generated authenticated handler intentionally returns only an iframe URL and expiry. For direct React integration, implement an equivalent authenticated backend route returning the scoped token, dashboard ID, service origin and expiry. Keep the same server-side permission checks; do not parse credentials into logs or accept browser-supplied row policies.

Use [iframe embedding](../EMBEDDING.md) if you prefer the ready-made session and event integration. For lower-level renderer and client options, see the [React package reference](../../packages/react/README.md).

## Custom charts

[Use your own charts with governed metrics](https://flashboard.mintlify.app/embedding#use-your-own-chart-library) · Read `analyticsCatalog` before using `queryAnalytics`. Restrict the signed view, metrics, dimensions, filters and time grains. Verify totals against the saved chart and deny an out-of-scope field. Reuse results across renderers. A fixed chart filter does not constrain new groupings.

## Change accounts safely

Keep the viewer client stable while one session is active. Unmount the report and discard the previous result before switching users. Create a new client with the new viewer token. In 0.8.1, `getDashboard(id, { signal })` and `analyticsCatalog(id, { signal })` accept an AbortSignal just like queries. The saved dashboard components cancel the previous metadata read automatically. Retry a temporary load failure with the Retry button. For a denied or expired grant, check membership again on your server.

A single chart is a presentation choice. Put restricted data on a separately authorized dashboard. For a custom chart, read [one result in multiple views](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/#query).
