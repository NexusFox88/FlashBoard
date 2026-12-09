# @flashboard/react

React 19 components for saved Flashboard dashboards. This package renders authorized query results; it does not connect to databases, run an agent, authenticate application users or issue embed sessions.

Install this archive together with the matching @flashboard/schema and @flashboard/client archives from a verified preview bundle. Public npm publication is not assumed. The consuming application supplies React 19 and a bundler with CSS imports.

## Render a saved dashboard

```tsx
import { EmbeddedDashboard } from "@flashboard/react";
import "@flashboard/react/styles.css";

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

Saved-dashboard edits and revocation can invalidate a still-unexpired session. Renew only after rechecking the user's permission; never retry with an administrator token. The component displays loading/error states internally. It has no host-ready/error callback or iframe postMessage protocol.

Charts provide filters, detail tables, applicable paging, series legend toggles and scoped CSV export. CSV contains the bounded displayed result, not the entire database. Clearing a visual filter cannot remove signed row restrictions. Hiding a series does not restrict data access.

## Use a preloaded dashboard

DashboardView accepts a saved Dashboard, a client with queryChart, and an optional onFilterChange callback. Use the public client to load the dashboard with the same scoped credentials. The callback reports interactive filters, not authorization policy. A custom client is responsible for preserving the server's authorization boundary; never replace signed restrictions with browser-selected filters.

For a plain iframe integration, use the generated host from `flashboard init`. React components are optional for that route; a stable iframe element and backend session renewal are sufficient. This package ships JavaScript, TypeScript declarations, the stylesheet and MIT license.
