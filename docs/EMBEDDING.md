# Embed in your application

[Test two tenants in one iframe](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/) using local sample logins. Filter Acme to US, check the two exported rows, then revoke detail access and verify the service returns 403.

Start with [tenant row policies](embed/row-level-security.md), [create a viewer](embed/create-embed-session.md) and [check the renderer origin](embed/allowed-origins.md). On logout, [revoke existing access](embed/revoke-embed-session.md) before reporting success.

## What to implement in your host

Give the page a same-origin endpoint that returns a fresh iframe URL using the current application login. Load the URL directly into the frame. Avoid recording it in analytics events or request logs. For a complete route, see [the Next.js viewer handler](../examples/next-postgres/app/api/viewer/route.js).

| Event              | Host responsibility                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| First visit        | Verify membership, issue the grant and set the frame URL                                                |
| Approaching expiry | [Renew](embed/renew-embed-session.md) after repeating authorization                                     |
| Tenant change      | Hide the previous frame, [revoke the old scope](embed/revoke-user-access.md) and start with fresh state |
| Logout             | Remove the frame and prevent both replay and new issuance                                               |

## Choose the UI your customer needs

| Goal                                     | Start here                                                                                                | Your app owns                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Show a complete dashboard in any app     | [iframe events](embed/iframe-events.md) and [HTML, Vue or SvelteKit](../examples/host-adapters/README.md) | The login, session renewal and surrounding controls |
| Place a KPI or chart inside a React page | [React components](reference/REACT.md)                                                                    | Layout and loading, empty and retry states          |
| Reuse an existing chart library          | [Field discovery](embed/analytics-catalog.md) and [one query for three views](QUERY_ANALYTICS.md)         | Rendering and the lifetime of the rows              |
| Issue sessions from a different server   | [HTTP examples](embed/viewer-http.md)                                                                     | Membership checks, tenant policy and revocation     |

A single chart changes what you render. A dashboard grant can still authorize the other charts. Publish a separate dashboard if the customer must never access them.

## Start with a complete login example

[Run team analytics with a real Next.js login](https://github.com/NexusFox88/saas-starter/tree/flashboard-activity). This FlashBoard-maintained fork of the Next.js SaaS Starter uses its existing PostgreSQL activity log and team roles. Compare two owners, then demote one and verify the next request returns 403.

If you want a runnable application instead of assembling callbacks, generate the OIDC host:

```sh
npx --yes @flash_board/cli@0.8.1 init-oidc analytics-app
```

The generated `README.md` walks through your identity provider, callback URL, private credentials and tenant grants. The host implements authorization-code login with PKCE, verified ID tokens, HttpOnly application sessions, permission checks on every renewal, and sign-out. It uses the same iframe integration described below.

Start with [Your first dashboard](FIRST_DASHBOARD.md) to obtain a working service and dataset without editing deployment configuration. Copy that example's private `host/.env` into your new application, stop the preview host, then follow the generated guide to add your real OIDC provider. Identity-provider credentials and user permissions necessarily come from your own application; the example does not invent them.

The application maps verified **issuer + subject** to `tenant_id` in its private `permissions.json`. An authenticated user without a grant gets no dashboard session. A browser-supplied tenant, dashboard ID or empty row filter never replaces server policy.

### Verify access in one browser

Use the 0.8.1 host and service for this test. With the sample orders, give Acme `"permissions": {"filters": true, "stateControls": ["country"], "details": true, "exportCsv": true}` and Beta `"permissions": {}` in their private grants.

1. Sign in as Acme. Use the application toolbar to apply **Country → US**. Revenue should change from 4,000 to 2,600 and stay there after renewal.
2. Replace Acme's permissions with `{}` on the server. Refresh the session. Revenue returns to 4,000. Confirm that the toolbar, orders and CSV controls disappear. A direct request for orders must return 403.
3. Sign out, then sign in as Beta in the same browser. Confirm 9,000 and no Acme label, selection or rows. Keep shared dashboard descriptions tenant-neutral. Render the workspace name in the application from the verified login.

The host uses a bounded in-memory login store. For a replicated deployment, replace it with a shared expiring session store. The OIDC host revokes sessions for a login on logout or permission removal; see [End access immediately](#end-access-immediately). Use matching service, CLI and client builds for that extension.

Add a saved dashboard to your product using an iframe. Your backend authenticates the viewer and requests a short-lived session; the browser displays the authorized result.

## Before you start

You need a running FlashBoard service, a saved dashboard and an application with a backend. Complete [your first dashboard](FIRST_DASHBOARD.md) for a local preview. Production customer access also needs your application's existing login and permissions.

Use an iframe when you want a separate analytics view that works in any web framework. Use the [React component](reference/REACT.md) when you want to render within your React component tree.

## 1. Generate the integration files

In your application project:

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.8.1
npx --no-install flashboard init analytics-host
```

This creates a new directory without changing your app. Use these files from it:

| File                        | Where it belongs                                                         |
| --------------------------- | ------------------------------------------------------------------------ |
| `authenticated-session.mjs` | Backend: adapts verified identity and permissions into an embed session. |
| `session.mjs`               | Frontend: obtains and renews sessions.                                   |
| `embed-events.mjs`          | Frontend: validates dashboard and chart status messages.                 |
| `index.html`                | Working local example showing how the browser modules fit together.      |

The generated `server.mjs` is a fixed-policy local preview. It does not authenticate your customers. Integrate the authenticated adapter below into your existing backend.

## 2. Match the two origins

For an app at `https://app.example.com` and FlashBoard at `https://analytics.example.com`:

| Setting                | Value                               | Configure in         |
| ---------------------- | ----------------------------------- | -------------------- |
| `PUBLIC_APP_URL`       | `https://analytics.example.com`     | FlashBoard service   |
| `EMBED_PARENT_ORIGINS` | `["https://app.example.com"]`       | FlashBoard service   |
| `hostOrigin`           | `https://app.example.com`           | Your session handler |
| `allowedOrigins`       | `["https://analytics.example.com"]` | Session issuance     |

The parent is your app; the renderer is the page inside the iframe. The backend's private API address may differ from the browser-visible renderer address. Use exact origins, including ports in local development.

## 3. Add an authenticated session endpoint

Install `@flash_board/client@0.8.1` in your backend and copy `authenticated-session.mjs` there. Mount the following handler at `/api/analytics/session` using a framework that accepts Web `Request` and `Response` objects:

```js
import { createClient } from "@flash_board/client";
import { createAuthenticatedSessionHandler } from "./authenticated-session.mjs";

const admin = createClient({
  baseUrl: process.env.FLASHBOARD_URL,
  token: process.env.FLASHBOARD_ADMIN_TOKEN,
  timeoutMs: 10000,
});

export const POST = createAuthenticatedSessionHandler({
  hostOrigin: "https://app.example.com",
  authenticate: (request) => appAuth.getVerifiedUser(request),
  authorize: async (user) => {
    const access = await appPermissions.getAnalyticsAccess(user.id);
    if (!access) return null;
    return {
      dashboardId: access.dashboardId,
      rowFilters: [{ field: "tenant_id", op: "eq", value: access.tenantId }],
    };
  },
  issue: ({ dashboardId, rowFilters }) =>
    admin.createEmbed(dashboardId, {
      expiresIn: 900,
      allowedOrigins: ["https://analytics.example.com"],
      rowFilters,
    }),
});
```

**Application-specific pieces:** `appAuth` and `appPermissions` represent your existing login and permission services. Implement/import them; they are not FlashBoard APIs. Return `null` for no login or denied access. Every chart dataset must expose the actual tenant field used by your policy.

For Express-style Node requests, use your framework's supported Web Request/Response bridge. Do not pass `IncomingMessage` directly. Apply your framework's normal session and CSRF protections.

**Expected:** an authenticated, authorized same-origin POST returns `{url, expiresAt}`. No login returns 401; denied access returns 403. A browser-supplied tenant ID must not influence the server's grant.

### Give customers summaries and finance teams order details

> Use matching 0.8.1 server, client and renderer packages. Version 0.2.2 does not accept `permissions`.

A customer can see revenue by market without seeing individual orders. Keep the tenant restriction in the backend and derive the allowed operations from the verified login. This example assumes the dashboard author has enabled drill paths and explanations where appropriate.

```ts
const permissions = access.canInspectOrders
  ? {
      filters: true,
      comparison: true,
      drill: true,
      details: true,
      explain: true,
      exportCsv: true,
    }
  : { filters: true };

const session = await admin.createEmbed(access.dashboardId, {
  allowedOrigins: ["https://analytics.example.com"],
  rowFilters: [{ field: "tenant_id", op: "eq", value: access.tenantId }],
  accessKey: verifiedLoginAccessKey,
  permissions,
});
```

| Allow this operation                                          | Grant                      |
| ------------------------------------------------------------- | -------------------------- |
| Change dimension filters, ordinary dates or viewer parameters | `filters`                  |
| Override an author's comparison window                        | `comparison`               |
| Navigate grouped results                                      | `drill`                    |
| See non-aggregated charts                                     | `details`                  |
| Drill into source rows                                        | Both `drill` and `details` |
| Read a chart explanation enabled by its author                | `explain`                  |
| Use the built-in download or client CSV export                | `exportCsv`                |

Use `permissions: {}` for fixed summaries. Each supplied permissions object denies omitted operations. A dashboard-level object caps all sessions. With both objects present, only operations allowed by both survive. Omitting both preserves legacy behavior. Signed draft review uses the same policy. Keep sensitive dimensions out of authorized aggregates. Viewers can copy any value they receive even with CSV disabled.

For the generated authentication adapter, return `permissions` alongside `rowFilters` from `authorize` and forward it in `issue`. For the OIDC example, add it to each private grant in `permissions.json`. The local starter accepts `FLASHBOARD_VIEWER_PERMISSIONS='{"filters":true}'` in its private environment file.

Test the same dashboard with two logins. A summaries-only user should see no source table or download. Direct source queries return HTTP 403 with `VIEWER_OPERATION_DENIED`. The finance login can open its own orders. Renewing the same access key with a narrower grant revokes earlier grants for that login and issuer on the same dashboard. Draft replacements are scoped to that draft. Always revoke explicitly on logout and on access removal. Already delivered rows cannot be recalled.

### Refresh data from your own toolbar

> Requires a matching 0.8.1 service and client. A 0.2.2 iframe continues to send notifications. Disable the toolbar if the capability handshake fails.

Add `controlOrigin: "https://app.example.com"` to the session policy on your backend. Set it to the origin hosting your toolbar. Keep the iframe's origin in `allowedOrigins` and allow the host in your deployment's framing policy. A fragment alone cannot authorize commands.

```js
import { createDashboard } from "@flash_board/client/embed";

const controller = createDashboard({
  frame: document.querySelector("#analytics"),
  session, // {url, expiresAt} from your authenticated endpoint
});
const off = controller.on("chart", (event) => {
  updateQueryStatus(event.chartId, event.status);
});
const { capabilities } = await controller.ready();
if (capabilities.includes("refresh")) {
  refreshButton.onclick = () => controller.refresh().catch(showRefreshError);
}
```

Provide the button, status display and error handler in your application. Refresh keeps the current filters. Its promise acknowledges the command. Use chart success or error notifications to report actual query completion. Call `controller.navigate(nextSession.url)` on renewal and `off()` plus `controller.destroy()` on unmount. A five-second `UNSUPPORTED_PROTOCOL` error means the toolbar should stay disabled. The original chart notifications keep working. In the generated starter, **Refresh data** reruns queries and **Refresh session** asks your application for new access.

### Drive a comparison from your application

[Try the sample toolbar](FIRST_DASHBOARD.md#compare-from-the-host-toolbar). If the host already provides filters, issue the signed session with `theme: { controls: "collapsed" }`. Authorized users can still expand **Dashboard controls**. Omitted or `"expanded"` keeps the original layout. Only the signed permissions determine access.

Give the signed session `controlOrigin` as described above. Start with the exact filter field and date control ID in your saved dashboard. Keep tenant restrictions in the backend. For the sample below the dashboard has a text field named `market` and a comparison control named `comparison-period`.

```js
// Trusted backend, inside createEmbed's policy
const permissions = {
  filters: true,
  comparison: true,
  stateControls: ["market", "comparison-period"],
};
```

Attach those permissions to the backend grant. In the generated local starter the equivalent private setting is `FLASHBOARD_VIEWER_PERMISSIONS='{"filters":true,"comparison":true,"stateControls":["market","comparison-period"]}'`. An authorized dimension appears in the application's toolbar. The comparison dates can come directly from your own date picker.

```js
// Browser, after controller.ready()
await controller.setState({
  version: 1,
  filters: { market: "US" },
  dates: {
    "comparison-period": {
      kind: "comparison",
      range: { kind: "absolute", start: "2026-03-10", end: "2026-03-12" },
      baseline: { kind: "absolute", start: "2026-02-10", end: "2026-02-12" },
    },
  },
});

const current = await controller.getState();
const stopSync = controller.on("stateChanged", (next) => {
  updateApplicationFilters(next.filters);
});
```

The end dates are exclusive. Bind the two controls to a trend and leave your all-time KPI unbound. Changing both controls in one call reruns the trend once and leaves the KPI alone. Invalid input rejects the whole patch. Show feedback next to the control indicated by `error.field`. Use chart notifications to check the query itself.

- To change one selection call `setFilters({market: "EU"})`, `setDateRange(id, range)` or `setComparison(id, range, baseline)`. Pass `null` to clear a dimension or ordinary date. `reset()` restores author defaults.
- Read-back requires explicit `stateControls` or `statePaths`. Check for `getState` in the negotiated capabilities before reading. Without it the iframe can accept authorized changes without returning selections. Only enable path sharing when the host is allowed to receive dimension values.
- On React use a stable `connectViewer` callback on `EmbeddedDashboard`. It receives the current dashboard and a controller with `getState`, `setState`, `subscribe`, `refresh` and `reset`. Return the unsubscribe function to release listeners when the session changes.
- Call `stopSync()` on unmount. Do not put selection values in a public URL or log where they could expose customer information.

### Open an order from a dashboard row

With 0.8.1, show **Open order** next to a visible order ID. The viewer can open that order with a click or Enter without changing the chart's filters. Follow the [complete order example](https://github.com/NexusFox88/FlashBoard/tree/v0.8.1/examples/order-link) for the chart, signed session and application route.

- Add `action: { name: "openOrder", field: "id" }` to a source table chart or a chart with an `id` detail column.
- Set `details: true` and `actions: ["openOrder"]` in both dashboard and session permissions. Drill details also need `drill: true`. Sign the application origin as `controlOrigin`.
- Subscribe with `controller.on("action", handler)`. The handler receives `{ name: "openOrder", payload: { orderId: "1" } }`. Use your authenticated order endpoint to check access before routing. Leave the dashboard open on denial. Repeat authorization on the destination page.
- Unsubscribe on logout or account change and discard pending responses. Test a different tenant's order ID directly against the order endpoint. It should return 403 or 404.

For example, the host can pair a signed session with the [order handler](https://github.com/NexusFox88/FlashBoard/blob/v0.8.1/examples/order-link/host.mjs). Provide your own router, API helper and notice component.

```js
import { attachOrderLink } from "./host.mjs";

const detach = attachOrderLink(controller, {
  readOrder: (id) => api.get("/api/orders/" + encodeURIComponent(id)),
  navigate: (path) => router.push(path),
  onDenied: () => showNotice("Order unavailable"),
});
```

Return a verified order object with an `id` from `readOrder`. The action grants no access to the destination. Call `detach()` before switching accounts or unmounting.

### Return to the same view after closing an order

Use [private bookmarks](https://github.com/NexusFox88/FlashBoard/tree/v0.8.1/examples/bookmarks) with 0.8.1. This keeps the user's market, date range and drill position when your router unmounts the iframe.

1. Offer **Save view** when `(await controller.ready()).bookmarkFingerprint` is present. The session must allow reading all visible controls and any drill paths. Keep the save action hidden when a selection would be omitted.
2. Send `await controller.getBookmark()` to your authenticated server. Store it under the current user, tenant and dashboard. The example uses SQLite and returns a random reference. Put only that reference in the link.
3. When the user returns, verify login and dashboard access again. Load their private record and issue a fresh session. Pass both to `createDashboard({ frame, session, bookmark })` before the first chart query.
4. If the record is missing or `ready()` rejects with `BOOKMARK_INVALID`, explain that the saved view is unavailable. Offer **Open default view** as a separate action. Do not automatically retry without the original conditions.

For a return link, save the selection **before** leaving the dashboard route. The host must implement these authenticated endpoints and reject failed reads. Store only the returned reference in browser history.

```js
const { ref } = await api.post("/api/views", await controller.getBookmark());
history.replaceState(null, "", "/analytics?view=" + encodeURIComponent(ref));
```

On the return route, request the private record and a new session. In this example, `api` rejects non-2xx responses and the route handles errors by showing **Saved view unavailable**. Mount the dashboard only after a successful read.

```js
const ref = new URL(location.href).searchParams.get("view");
if (!ref) throw new Error("Missing view reference");
const bookmark = await api.get("/api/views/" + encodeURIComponent(ref));
if (!bookmark) throw new Error("Saved view unavailable");
const session = await api.post("/api/analytics/session");
const restored = createDashboard({ frame, session, bookmark });
await restored.ready();
```

**Verify the first request.** Filter a test account to US, save the view and open an order. Return, then reload the link. The first query on each visit must already be filtered to US. Another account must be unable to load the reference. Remove the original viewer’s filter permission and retry. No unfiltered query should run.

A saved “previous month” moves with the reporting calendar. A saved March 10–11 comparison keeps those exact days. A bookmark stores selections, so it can show new data when the source changes.

### Put one chart in a React page

A customer profile may need just one total or a revenue trend. Use a saved chart ID to fetch its data without running queries for the rest of the dashboard. Keep issuing a short-lived viewer session from your backend. For React, include the **application's browser origin** in `allowedOrigins`. Replace the token on renewal. Unmount on logout.

```tsx
import { MetricCard } from "@flash_board/react";
import "@flash_board/react/styles.css";

<MetricCard
  key={loginId}
  baseUrl={analyticsUrl}
  dashboardId={dashboardId}
  chartId="amount"
  token={session.token}
  theme={{ mode: "dark", font: "system", radius: 12, spacing: 16 }}
/>;
```

Choose `MetricCard` for a saved metric, `DataTable` for a saved table and `Chart` for any saved chart type. The component loads authorized dashboard metadata to find its controls. A missing or mismatched chart shows **Chart unavailable** before any chart data request. Picking one chart changes what the page renders. The session can still access other authorized charts on the same dashboard. Use a separate dashboard for a narrower audience.

The [React example](https://github.com/NexusFox88/FlashBoard/blob/main/examples/react-chart/app.tsx) puts a US orders toggle next to a single chart. It uses a stable `connectViewer` callback and `useFilters`. Only selections the host can read appear in the hook. Try switching users while a request is running. The previous user's result must disappear.

### Use your own chart library

[Follow the queryAnalytics reference](QUERY_ANALYTICS.md) for a reusable table and chart pair. [Separate author and issuer credentials](AGENT_EMBEDDING.md) before letting an agent change dashboard definitions.

[Run the React and ECharts example](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/) to compare a custom chart and a table using one result. The [Next.js Route Handler](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/) issues separate grants for the iframe and the custom view. Keep distinct access keys when grants have different permissions. Revoke both on logout or account change. The sample uses synthetic sign-ins and enforces the tenant filter in FlashBoard, without PostgreSQL RLS.

If your product already has a chart library, keep the chart code in your app. The [ECharts example](https://github.com/NexusFox88/FlashBoard/tree/main/examples/analytics) uses an authorized semantic metric to render a total, a market breakdown and a table. Switching renderers needs no new query.

First decide whether the viewer may regroup the metric. If the viewer must see one fixed chart with its exact filters, use the saved chart component. A headless grant permits new groupings over the semantic view. Keep mandatory row restrictions in your signed tenant policy or model. A chart's display filters do not carry over.

1. Save a dashboard that uses the semantic view. Add `permissions.analytics` with the view ID and the allowed metric IDs, dimensions, filter fields and time grains.
2. On your backend issue a viewer session with the same or a smaller analytics scope. Include the application's browser origin in `allowedOrigins`. Keep user and tenant restrictions server-side.
3. Read `client.analyticsCatalog(dashboardId)` to build permitted choices. Call `client.queryAnalytics(dashboardId, query)` or use the React hooks `useMetric` and `useAnalyticsQuery`. A comparison additionally needs date filtering and comparison permissions.
4. Validate the total against an independent query and test a different tenant. Confirm a hidden metric fails, switching display modes leaves the request count unchanged, and switching accounts clears prior results.

### Match the host theme

React accepts a `theme` prop. For an iframe include `theme` when your backend issues the session. The renderer accepts light and dark modes, three font presets and bounded values. Arbitrary CSS, HTML and URLs are rejected. Check the chart on both phone and desktop.

```js
const theme = {
  mode: "dark",
  foreground: "#eef4fa",
  surface: "#192638",
  accent: "#88caff",
  palette: ["#75bfff", "#58d9c9", "#ffc06e"],
  font: "system",
  radius: 12,
  spacing: 16,
};
```

Use six-digit hex colors. Supply one to eight palette entries. Explicit series colors take precedence over the palette. Font choices are `system`, `serif` and `mono`. Radius accepts 0–32 pixels and card padding accepts 4–36 pixels. Check contrast when overriding the defaults.

When your app already has a filter bar, use `theme: { controls: "collapsed" }` in 0.8.1. Viewers can expand **Dashboard controls** for permitted selections. Omit this setting or use `"expanded"` for the usual layout. Authorization stays on the server. [Run the comparison demo](FIRST_DASHBOARD.md#compare-from-the-host-toolbar) to check both directions.

## 4. Mount the iframe and renew its session

Copy `session.mjs` and `embed-events.mjs` into your frontend's served modules. Add the frame and a status element:

```html
<p id="analytics-status" role="status"></p>
<iframe
  id="analytics"
  title="Customer analytics"
  referrerpolicy="no-referrer"
  style="width:100%;height:720px;border:0"
></iframe>
```

Load this as a browser module after those elements exist:

```js
import { createSessionController, SessionRequestError } from "./session.mjs";
import { observeEmbed } from "./embed-events.mjs";

const frame = document.querySelector("#analytics");
const status = document.querySelector("#analytics-status");
const observer = observeEmbed({
  frame,
  onEvent(event) {
    if (event.kind === "dashboard")
      status.textContent = `Dashboard: ${event.status}`;
    if (event.kind === "chart" && event.status === "error")
      status.textContent = "A chart could not load. Try again.";
  },
});
const sessions = createSessionController({
  async issue() {
    const response = await fetch("/api/analytics/session", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new SessionRequestError(response.status);
    return response.json();
  },
  onSession: (session) => observer.navigate(session.url),
  onStatus(event) {
    if (event.clearSession) observer.clear();
    if (event.state === "error")
      status.textContent = "Analytics session unavailable.";
  },
});
void sessions.refresh();
const onVisibility = () => {
  if (!document.hidden) void sessions.resume();
};
document.addEventListener("visibilitychange", onVisibility);

// Call from your app's logout, user-switch and page/component teardown paths.
export function disposeAnalytics() {
  document.removeEventListener("visibilitychange", onVisibility);
  sessions.stop();
  observer.clear();
  observer.stop();
}
```

For an SPA, remove registered page listeners when the component unmounts; create a new controller for the next user. The generated `index.html` also demonstrates manual retry, page teardown and browser back/forward handling.

**Expected:** the dashboard loads without a separate FlashBoard login. Renewing the same dashboard updates its credential while keeping filter state. The observer validates the sender, origin and channel before forwarding events; use it instead of accepting arbitrary `postMessage` payloads.

## 5. Verify customer access

Sign in as two test users with different tenant grants. Compare each dashboard with known source totals. Test filters and CSV under both accounts, then log out: the iframe should clear and the session endpoint should reject further requests.

A country filter is a viewer control, not authorization. Signed tenant restrictions remain applied when a viewer changes filters or exports data. Clearing a frame does not revoke a copied token; it remains valid until expiry or dashboard-wide revocation. Use short sessions and `revokeEmbeds` when you intend to revoke every session for a dashboard.

## Handle common integration failures

| Symptom                           | Check                                                                                  |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| Frame blocked                     | Service `EMBED_PARENT_ORIGINS` includes the exact app origin.                          |
| Session endpoint returns 403      | The app request Origin and current user permissions.                                   |
| Chart API rejects the session     | Renderer origin, token expiry and dashboard revision.                                  |
| Dashboard loads but a chart fails | Query completion events, dataset fields and row-policy fields.                         |
| CSV does not download             | If you added iframe sandboxing, include `allow-downloads` and verify browser behavior. |
| Filters reset during renewal      | Keep the same iframe and dashboard path; do not key/remount it on each token.          |

For field definitions and response formats, use [API and SDK](reference/API.md). For HTTPS and service operations, see [deployment](DEPLOYMENT.md).

## End access immediately

Available in **0.8.1**. Keep the service, CLI and renderer on matching versions; see the [upgrade guide](https://flashboard.mintlify.app/upgrade).

Deleting your application's cookie does not invalidate an iframe bearer token. Give each application login a stable, opaque `accessKey` when issuing its embed sessions. Derive it in your backend from the verified login session ID, not a user ID, tenant ID, browser parameter or cookie value forwarded without verification. Renewals of that login reuse the key. A second login receives a different key, even for the same user.

```js
const session = await client.createEmbed(dashboardId, {
  allowedOrigins: ["https://analytics.example.com"],
  rowFilters: [{ field: "tenant_id", op: "eq", value: verifiedTenantId }],
  accessKey: verifiedLoginAccessKey,
  quotaKey: verifiedTenantQuotaKey,
  expiresIn: 300,
});

// End every currently issued session for this one login, including renewals.
await client.revokeEmbedSessions(dashboardId, {
  accessKey: verifiedLoginAccessKey,
});
// Or end just one issued capability; keep other renewals/logins running.
await client.revokeEmbedSessions(dashboardId, { sessionId: session.sessionId });
```

`accessKey` groups revocation; `quotaKey` groups query quotas. They serve different purposes. Keep both opaque and backend-controlled. Neither grants access by itself. The service stores only the dashboard-scoped hash of `accessKey`; it is absent from signed tokens, diagnostics and audit events. `sessionId` is returned on new issuance and is not itself a bearer credential.

The revoke endpoint requires a bootstrap credential or `embeds:write` service credential authorized for the dashboard's data connections. It returns `{ dashboardId, revoked }`; repeating a revoke safely returns zero. It revokes **existing** sessions, not future issuance. Your login system must stop issuing before revocation, and handle an in-flight issuance that finishes after logout. The generated OIDC host marks the login inactive, revokes its sessions, and rechecks login state after every issuance; a late result is revoked and never delivered. A failed revocation returns 503 and keeps a retryable sign-out path rather than reporting success. Removing a permissions-file grant ends that login and revokes its existing embeds when its next issuance or renewal checks permissions. It is not a background membership watcher.

The generated OIDC host caps embed expiry at application-login expiry. Revoking a service credential also invalidates the new sessions it issued, and their lifetime cannot exceed the issuer's expiry. Other issuers and other logins remain usable. Previously displayed data cannot be erased remotely; revocation blocks subsequent requests, checks again before database dispatch, and discards results if access ends while a query is running. It does not promise immediate database-side termination.

Each instance retains at most 10,000 active issued sessions in its existing metadata store. Issuance removes expired/invalid records and rejects overflow with `EMBED_SESSION_LIMIT`; it never evicts a valid session to make room. Use short TTLs and revoke ended logins. Records survive restarts in JSON and SQLite. Pre-upgrade tokens without a session ID retain their existing TTL/revision/key boundaries; use dashboard-wide revocation or rotate the signing key without overlap to invalidate them immediately.

### Signing rotation and recovery

Routine rotation can retain the old signing key for a fixed, bounded overlap as described in [deployment](DEPLOYMENT.md). Session revocation is checked even when an old signature is accepted. Restoring an older metadata backup can restore an earlier authorization state: before exposing a recovered service, set a **fresh `TOKEN_SECRET` with no previous keys**, then issue new sessions after verifying current application membership and service credentials. Do not reuse signing keys and claim that revocations survive rolling back their storage. Restoring metadata does not restore source data or external login state.

Backend CLI equivalent:

```sh
printf '%s\n' '{"sessionId":"<issued-session-uuid>"}' | flashboard dashboard revoke-session <dashboard-id> -
```

For MCP, use `flashboard_embed_session_revoke` with `dashboardId` and `target: { sessionId }` or `target: { accessKey }`. Keep bearer tokens in private artifacts, never model output. Dashboard-wide `revokeEmbeds` remains available for incidents affecting every viewer of one dashboard.
