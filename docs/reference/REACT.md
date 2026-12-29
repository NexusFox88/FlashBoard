# React SDK for embedded analytics

Use `@flash_board/react` to embed a single chart or a dashboard in React 19 without an iframe. If your backend already returns the rows, start with `ResultChart`. It renders the data you pass in and makes no network requests.

[Run the Next.js example](https://github.com/NexusFox88/nextjs-ai-usage-dashboard#embed-one-react-chart-without-an-iframe) to switch between a React chart and a full iframe dashboard under the same login. For a smaller project, [download the single-chart example](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) with SQLite and a browser test.

For a signed-in SaaS, decide which server applies the tenant rule before choosing a renderer. [Compare the same PostgreSQL query in FlashBoard, Metabase and Superset](https://nexusfox88.github.io/FlashBoard/agent-friendly-embedded-bi/).

## Choose where the query runs

| What you need                                       | React entry point                             | What the browser receives                             |
| --------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------- |
| A chart over rows fetched by your backend           | `ResultChart` from `@flash_board/react/chart` | Authorized rows and column names                      |
| One saved chart with host styling                   | `Chart` from `@flash_board/react/chart`       | A viewer session, then one chart result               |
| A saved report with filters, drill and CSV controls | `EmbeddedDashboard` from `@flash_board/react` | A viewer session, report definition and query results |
| Your own Recharts or ECharts components             | `useChart` from `@flash_board/react/hooks`    | One result shared by your components                  |

In an existing React 19 project, install the SDK and its viewer client.

```sh
npm install @flash_board/react@0.8.1 @flash_board/client@0.8.1
```

Import `@flash_board/react/styles.css` once. In Next.js, you can put that import in the root layout.

## Render a chart with your own rows

Paste this component into a client page. Select **Atlas** with a click or Enter. The label changes, and **Show table** displays the same three totals. Neither action calls FlashBoard.

```tsx
"use client";

import { useState } from "react";
import { ResultChart } from "@flash_board/react/chart";
import "@flash_board/react/styles.css";

const rows = [
  { model: "Atlas", tokens: 1839600 },
  { model: "Forge", tokens: 1795800 },
  { model: "Swift", tokens: 1949100 },
];

export function ModelUsage() {
  const [model, setModel] = useState("All");
  return (
    <>
      <p aria-live="polite">Selected model: {model}</p>
      <ResultChart
        type="bar"
        title="Output tokens by model"
        x="model"
        y="tokens"
        data={{
          columns: ["model", "tokens"],
          rows,
          rowCount: rows.length,
          truncated: false,
        }}
        onSelect={(_, value) => {
          if (typeof value === "string")
            setModel(model === value ? "All" : value);
        }}
      />
    </>
  );
}
```

### Connect the same chart to PostgreSQL

The [Next.js project](https://github.com/NexusFox88/nextjs-ai-usage-dashboard) uses this pattern for customer-facing AI usage. After starting the demo, open `/?view=chart` and choose **Paper Supply**.

1. The [report route](https://github.com/NexusFox88/nextjs-ai-usage-dashboard/blob/main/app/api/report/route.ts) checks the login and workspace membership. The backend issues a short-lived viewer grant with a mandatory workspace filter.
2. The [server query](https://github.com/NexusFox88/nextjs-ai-usage-dashboard/blob/main/lib/embed.ts) runs the saved `outputs` chart with that grant. The chart payload contains only model names, token counts and result shape. The viewer token stays on the server.
3. The [React page](https://github.com/NexusFox88/nextjs-ai-usage-dashboard/blob/main/app/console.tsx) passes the result to `ResultChart`. Selecting **Atlas** filters the host’s cost cards, request list and CSV. The three bars keep showing the whole workspace.

Check for **5,584,500 output tokens** in Paper Supply. Selecting Atlas changes the estimate from **$127.61 to $66.91**. Switch to **Studio North** and check for **11,169,000 output tokens** and a cleared model filter. The [browser test](https://github.com/NexusFox88/nextjs-ai-usage-dashboard/blob/main/test/browser.ts) compares each bar with the underlying requests and checks that revoked access returns 403.

The demo also sends authorized request details to the browser for the cost cards and CSV. If users may see only aggregates, leave the ledger out of your response. Hiding the table still leaves its rows available in browser memory.

## Embed a lightweight chart

Use `Chart` when the browser should fetch a saved visualization directly. Your backend checks membership and [issues a viewer session](../EMBEDDING.md). Return the service origin as `baseUrl`, the authorized `dashboardId` and a short-lived `token`. Include your application's exact browser origin in `allowedOrigins`. Keep the issuer credential on the server.

```tsx
"use client";

import { useMemo } from "react";
import { createViewerClient } from "@flash_board/client/viewer";
import { Chart } from "@flash_board/react/chart";
import "@flash_board/react/styles.css";

type Grant = { baseUrl: string; dashboardId: string; token: string };

export function Markets({ grant }: { grant: Grant }) {
  const { baseUrl, token, dashboardId } = grant;
  const client = useMemo(
    () => createViewerClient({ baseUrl, token }),
    [baseUrl, token],
  );
  return (
    <Chart
      client={client}
      dashboardId={dashboardId}
      chartId="markets"
      title="Revenue by country"
      type="bar"
      x="country"
      y="revenue"
    />
  );
}
```

Replace `markets`, `country` and `revenue` with the saved chart ID and its output columns. Check the browser’s Network panel for one successful chart query on a production mount. A dashboard grant can authorize other charts even if this component displays just one. Publish a separate dashboard when the audience must have narrower access.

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

```tsx
"use client";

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

If you already use [Recharts](https://nexusfox88.github.io/FlashBoard/recharts-embedded-dashboard/), [shadcn/ui](https://nexusfox88.github.io/FlashBoard/shadcn-dashboard-template/) or [ECharts](../QUERY_ANALYTICS.md), call `useChart` once above the plot and table. Both children read the same [saved result](../embed/query-chart.md). Switching views should leave the query count unchanged. [Compare the renderers](https://github.com/NexusFox88/FlashBoard/blob/v0.8.1/tests/g13/compare.jsx).

[Use your own charts with governed metrics](https://flashboard.mintlify.app/embedding#use-your-own-chart-library) · Read `analyticsCatalog` before using `queryAnalytics`. Restrict the signed view, metrics, dimensions, filters and time grains. Verify totals against the saved chart and deny an out-of-scope field. Reuse results across renderers. A fixed chart filter does not constrain new groupings.

## Change accounts safely

Keep the viewer client stable while one session is active. Unmount the report and discard the previous result before switching users. Create a new client with the new viewer token. In 0.8.1, `getDashboard(id, { signal })` and `analyticsCatalog(id, { signal })` accept an AbortSignal just like queries. The saved dashboard components cancel the previous metadata read automatically. Retry a temporary load failure with the Retry button. For a denied or expired grant, check membership again on your server.

A single chart is a presentation choice. Put restricted data on a separately authorized dashboard. For a custom chart, read [one result in multiple views](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/#query).
