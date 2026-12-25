# React embedding

[Run the Recharts example](https://nexusfox88.github.io/FlashBoard/recharts-embedded-dashboard/) or [use the shadcn/ui starter](https://nexusfox88.github.io/FlashBoard/shadcn-dashboard-template/). Both render [saved chart results](../embed/query-chart.md) in your own UI.

[Embed one React chart without an iframe](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) and verify the first render sends one chart query. The downloadable example includes a SQLite database and a browser test.

[Embed one chart in a React page](https://flashboard.mintlify.app/embedding#put-one-chart-in-a-react-page) · Show a customer one saved total, trend or table in your React layout. Match your theme and run only the selected chart. Keep a separate dashboard for audiences with different access.

For one saved chart, use `MetricCard`, `Chart` or `DataTable`. Import `@flash_board/react/styles.css`. Sign the exact app origin on the backend. Refresh the token and remount on login change. Check the first mount makes one chart query at both widths. Never use chart selection to restrict access.

For an iframe mounted from React, follow the [controller integration](../EMBEDDING.md#open-an-order-from-a-dashboard-row). Remove action listeners and destroy the controller in effect cleanup.

Use `EmbeddedDashboard` to render a saved dashboard inside your React tree. It uses the same scoped sessions and row restrictions as the iframe.

```sh
npm install --registry=https://registry.npmjs.org @flash_board/react@0.6.0 @flash_board/client@0.6.0 react@19 react-dom@19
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
