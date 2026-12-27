# @flash_board/react

Embed a chart or dashboard in React 19. Filter and export scoped results, inspect a chart value or render existing rows in your own UI.

[Choose an integration](https://nexusfox88.github.io/FlashBoard/#start) · [Explain a chart value](https://flashboard.mintlify.app/explanations) · [0.8.1 upgrade guide](https://flashboard.mintlify.app/upgrade)

[Try a single chart](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) · [Run the sample app](https://nexusfox88.github.io/FlashBoard/embedded-orders.tar.gz) · [Session setup](https://flashboard.mintlify.app/embedding)

Start with a complete page or copy one component. [Explore four React templates](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Browse source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Add a sales chart to an existing page

Use `Chart` when your app already owns the layout. The chart loads a saved query with a short-lived viewer session from your backend. Your application supplies React 19 and a bundler that imports CSS.

```sh
npm install @flash_board/react@0.8.1
```

```tsx
"use client";
import { Chart } from "@flash_board/react";
import "@flash_board/react/styles.css";

type Viewer = { baseUrl: string; dashboardId: string; token: string };

export function SalesByCountry({ viewer }: { viewer: Viewer }) {
  return <Chart {...viewer} chartId="markets" />;
}
```

Use the chart ID from your saved dashboard. To display the entire dashboard, import `EmbeddedDashboard` and render `<EmbeddedDashboard {...viewer} />`. Choosing one chart only changes the presentation. Grant access to a dashboard the viewer may read in full.

## Connect your login

1. Check the user's membership in your backend and issue a viewer token with a mandatory tenant filter. For direct React rendering, allow the exact application origin. Keep the issuer credential on the server.
2. Pass only the API origin, dashboard ID and viewer token. Replace the token before expiry after rechecking access. Keep the same component mounted during renewal. Remount for a different login and revoke the previous session.
3. Filter the chart and inspect a CSV export. Only the bounded displayed result is exported. Change accounts and replay the old request. Expect a denial after revocation.

## Choose how much UI to own

| Need                                     | Public API                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Drive saved filters from a toolbar       | [useFilters and connectViewer](https://github.com/NexusFox88/FlashBoard/blob/main/examples/react-chart/app.tsx)    |
| Show a custom loading or error indicator | EmbeddedDashboard with onStatusChange                                                                              |
| Render your own chart or table           | [useAnalyticsQuery or the TypeScript client](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/) |
| Ship an iframe without React             | [Generate a host with the CLI](https://www.npmjs.com/package/@flash_board/cli)                                     |

Check the [React guide](https://flashboard.mintlify.app/react-embedding) for selection events, renewal, themes and error handling.

[Source](https://github.com/NexusFox88/FlashBoard/tree/main/packages/react) · [Documentation](https://flashboard.mintlify.app/) · [Report a problem](https://github.com/NexusFox88/FlashBoard/issues) · MIT

## Change accounts safely

Keep the viewer client stable while one session is active. Unmount the report and discard the previous result before switching users. Create a new client with the new viewer token. In 0.8.1, `getDashboard(id, { signal })` and `analyticsCatalog(id, { signal })` accept an AbortSignal just like queries. The saved dashboard components cancel the previous metadata read automatically. Retry a temporary load failure with the Retry button. For a denied or expired grant, check membership again on your server.

A single chart is a presentation choice. Put restricted data on a separately authorized dashboard. For a custom chart, read [one result in multiple views](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/#query).
