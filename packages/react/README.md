# @flash_board/react

Embed customer-facing analytics in React 19. Render a single chart or dashboard with tenant-scoped data, filters and session renewal.

[Working example](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) · [Install FlashBoard](https://flashboard.mintlify.app/installation) · [Source](https://github.com/NexusFox88/FlashBoard)

React 19 components for saved Flashboard dashboards. This package renders authorized query results; it does not connect to databases, run an agent, authenticate application users or issue embed sessions.

Install @flash_board/react@0.4.1 from the public npm registry, together with React 19. Its internal FlashBoard dependencies are version-pinned. The consuming application supplies React 19 and a bundler with CSS imports.

## Render a saved dashboard

```tsx
import { EmbeddedDashboard } from "@flash_board/react";
import "@flash_board/react/styles.css";

export function Analytics({
  dashboardId,
  apiOrigin,
  sessionToken,
}: {
  dashboardId: string;
  apiOrigin: string;
  sessionToken: string;
}) {
  return (
    <EmbeddedDashboard
      dashboardId={dashboardId}
      baseUrl={apiOrigin}
      token={sessionToken}
    />
  );
}
```

Import the stylesheet once in your application entry point or the location required by your framework. In a framework with server and client components, place this interactive component behind its client boundary. Data loading runs in browser effects; the initial render shows loading state. These instructions do not certify every framework or SSR configuration.

Your authenticated backend requests a short-lived dashboard session from Flashboard with the correct row filters. Give this component only the resulting session.token, never the admin token or database credentials. For direct React rendering, allowedOrigins must include the consuming application's browser origin, because that document calls the API. For an iframe, it must include the renderer document's origin instead. Configure API/proxy access accordingly; a browser supplies Origin itself.

## Session renewal and interaction

The application obtains renewed sessions from its authenticated backend before expiresAt and updates the token prop. EmbeddedDashboard does not schedule renewal or call an application login endpoint. Keep the component mounted with the same dashboardId and baseUrl; do not key it by the changing token. It revalidates access, hides previous content while validation is pending and preserves same-dashboard filter/panel state. Changing dashboard or API address, unmounting or reloading resets that local state.

Saved-dashboard edits and revocation can invalidate a still-unexpired session. Renew only after rechecking the user's permission; never retry with an administrator token. The component displays loading/error states internally and exposes the optional callbacks below. The generated iframe host supports the notification protocol described in [the embedding contract](../../docs/CONTRACT.md#iframe-notifications).

Charts provide filters, detail tables, applicable paging, series legend toggles and scoped CSV export. CSV contains the bounded displayed result, not the entire database. Clearing a visual filter cannot remove signed row restrictions. Hiding a series does not restrict data access.

## Use a preloaded dashboard

DashboardView accepts a saved Dashboard, a client with queryChart, and an optional onFilterChange callback. Use the public client to load the dashboard with the same scoped credentials. The callback reports interactive filters, not authorization policy. A custom client is responsible for preserving the server's authorization boundary; never replace signed restrictions with browser-selected filters.

For a plain iframe integration, use the generated host from `flashboard init`. React components are optional for that route; a stable iframe element and backend session renewal are sufficient. This package ships JavaScript, TypeScript declarations, the stylesheet and MIT license.

## Observe React embedding

`EmbeddedDashboard` accepts `onStatusChange(event)` and `onFilterChange(filters)`. The exported `EmbedStatus` union reports loading, loaded, or error with dashboardId. Error events also include httpStatus (0 for transport failures) and accessDenied (true for 401/403). Events omit tokens, API URLs, raw error text and query results.

```tsx
<EmbeddedDashboard
  dashboardId={dashboardId}
  baseUrl={apiOrigin}
  token={sessionToken}
  onStatusChange={(event) => {
    if (event.status === "error" && event.accessDenied) {
      // Recheck login/permissions through your backend; never substitute admin credentials.
      setSessionNeedsReview(true);
    }
  }}
  onFilterChange={(filters) => setCurrentFilters(filters)}
/>
```

loaded means the dashboard definition was authorized and loaded, not that every chart query succeeded or the browser finished painting. Loading and completion events repeat for credential, dashboard or API changes. Late responses from replaced requests and unmounted components do not emit completion. Changing the status callback alone does not fetch again or replay the last event; callbacks should tolerate development Strict Mode effect replay. Callback exceptions are application errors, not service failures.

Filter callbacks report the current interactive filters after loading and when those filters change. They can contain viewer-entered business values: keep them in application state rather than logging them indiscriminately. They never include signed row policy and cannot change it. Same-dashboard renewal preserves filters; callback replacement can report the current selection again. Use stable callback references where appropriate. These hooks are for direct React embedding, not cross-window iframe messaging.

## Observe chart queries

DashboardView and EmbeddedDashboard accept `onQueryStatus(event)` with exported type ChartQueryStatus: `{dashboardId, chartId, requestId, status}`. Status is loading, success or error. Each new query gets a new requestId; its terminal event uses the same ID. This includes filters, pagination, retry and credential refresh. Completion means the query promise settled, not that browser painting finished. Errors contain no raw diagnostic; neither event includes result rows, counts, filters or credentials.

Superseded/unmounted requests may emit loading without a terminal event; discard their state when a new request for that chart starts or the dashboard/session changes. Changing a callback alone does not requery. Callbacks should tolerate development Strict Mode and must not be treated as authorization. The iframe bridge forwards these events using an independently scoped notification channel; React callbacks do not create that channel themselves.

An optional refreshKey string explicitly revalidates the current session even if the token is unchanged. The iframe renderer uses its notification channel as this key: two valid session responses can carry identical tokens when issued within the same signing second. Changing refreshKey preserves same-dashboard filter/panel state but creates a fresh client/read/query cycle.

## Interactive dates

Dashboards can declare `dateFilters` targeting individual charts. The renderer offers presets, custom dates, Apply and Reset. Clearing a control retains saved query limits and signed row restrictions. Only targeted charts re-query; session renewal preserves applied dates, and CSV exports the displayed selection.

`DashboardView` and `EmbeddedDashboard` also accept `onDateFilterChange(values)`. The map includes defaults and explicit nulls for cleared controls; it is separate from `onFilterChange`. Callback changes alone do not query. Do not treat the callback as an authorization decision. See [date control definitions and semantics](../../docs/DATE_CONTROLS.md).

Dimension controls may declare `targets: [{chartId,field}]`. `onFilterChange` returns logical control keys, while the service maps them per chart. Clicking an exposed category selects its eq/contains control; unrelated charts do not re-query. Same-definition renewal preserves selections; changed bindings/dashboard reset them. See [shared dimension controls](../../docs/DIMENSION_FILTERS.md).

Applied dimension/date/comparison selections share an in-memory history: Undo, Redo, Reset all and direct return to a retained step. Same-definition session renewal preserves the current position; changing either control definition or dashboard resets the combined state. Up to 50 changes plus the initial view are retained, with no storage/URL persistence. Existing selection callbacks report restored values; current client credentials are always used. See [selection history](../../docs/FILTER_HISTORY.md), available in 0.4.1.

Declared `chart.drilldown` paths enable category clicks, breadcrumbs and scoped source-row tables. `onDrillChange(paths)` reports a chart-ID map of `{values, details?}`; overview charts are omitted. These paths share Undo/Redo with dimension/date controls. A changed chart query/drill definition clears history; renewal preserves paths and resets table paging. See [drill and source rows](../../docs/DRILLDOWN.md) for authorization and supported combinations. FlashBoard source only.

Set `chart.showExplanation: true` to request explanation metadata with chart results and offer Explain this result. The panel follows filtering, drilling and renewal, and disappears while results load or fail. It publishes selected metric/dependency descriptions and registered source names, so review these for viewers before enabling it. Source freshness is explicitly unknown. See [result explanations](../../docs/EXPLAINING_RESULTS.md).

## New in 0.2.2

Compared charts with a drill path offer Current rows and Previous rows. Draft dashboards show their unpublished version in the header. See [draft review](https://flashboard.mintlify.app/releases#review-the-draft-in-your-app) and [comparison drill](https://flashboard.mintlify.app/drilldown#compare-the-rows-behind-two-periods).

## Order actions and private links in 0.3.1

Use the [iframe integration guide](https://flashboard.mintlify.app/embedding#open-an-order-from-a-dashboard-row) for signed `openOrder` actions and private bookmarks. Your application supplies the order endpoint, verified login and per-user view store. Check the first query after restoring and test a different account.

## Use one saved chart

Follow the [standalone chart example](https://github.com/NexusFox88/FlashBoard/blob/v0.4.1/examples/react-chart/app.tsx). Pass a stable login key and replace the viewer token on renewal. Clear the controller on disconnect.

| API                                                                           | Use it for                                                                                                                                                                 |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Chart`, `MetricCard`, `DataTable`                                            | Pass the same session props as `EmbeddedDashboard` plus `chartId`. Metric and table components require a matching saved type. Only the selected chart runs.                |
| `useChart({client, dashboardId, chartId, filters, dateFilters, drill, page})` | Fetch an authorized chart with your own UI. Keep the client stable with `useMemo` keyed on base URL and viewer token. Read `loading`, `error`, `code`, `data` and `retry`. |
| `useExplanation(options)`                                                     | Use in place of `useChart` for an explanation and the result in one request. Only request it for a chart and session that allow explanations.                              |
| `useFilters(viewer)`                                                          | Read `filters` and call `setFilters({market: "US"})`.                                                                                                                      |
| `useComparison(viewer, id)`                                                   | Read `comparison` and call `setComparison({kind: "comparison", range, baseline})`.                                                                                         |
| `useDrilldown(viewer, chartId)`                                               | Read `drill` and call `setDrill(null)` to return to the overview.                                                                                                          |

The last three hooks subscribe to the controller supplied by `connectViewer`. They share the component's selection history. Gate your controls on the available state. An absent controller has no active controls. Read-back of selections requires explicit session permissions. To update multiple controls in one operation, use `viewer.setState`.

Pass a typed `theme` prop or override scoped variables such as `--fb-text`, `--fb-surface`, `--fb-font`, `--fb-space`, `--fb-radius` and `--fb-series-0` on a parent. A selected chart still uses dashboard-level authorization. Never rely on hiding a chart to restrict its data.

For a separate semantic scope use `useMetric({client, dashboardId, viewId, metric})` for a single total or `useAnalyticsQuery({client, dashboardId, query})` for a grouped result. Both reuse the same cancellation and retry handling as saved charts. See [the example with ECharts](https://github.com/NexusFox88/FlashBoard/tree/v0.4.1/examples/analytics) for auth, compare and selection behavior.

## Order actions and private links in 0.3.1

Use the [iframe integration guide](https://flashboard.mintlify.app/embedding#open-an-order-from-a-dashboard-row) for signed `openOrder` actions and private bookmarks. Your application supplies the order endpoint, verified login and per-user view store. Check the first query after restoring and test a different account.
