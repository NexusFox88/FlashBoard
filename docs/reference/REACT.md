# React embedding

For an iframe mounted from React, follow the [controller integration](../EMBEDDING.md#open-an-order-from-a-dashboard-row). Remove action listeners and destroy the controller in effect cleanup.

Use `EmbeddedDashboard` to render a saved dashboard inside your React tree. It uses the same scoped sessions and row restrictions as the iframe.

```sh
npm install --registry=https://registry.npmjs.org @flash_board/react@0.3.1 @flash_board/client@0.3.1 react@19 react-dom@19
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
