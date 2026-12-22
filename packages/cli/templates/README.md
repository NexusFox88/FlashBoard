# Flashboard iframe starter

Requires Node 22+. No npm dependencies. Copy `.env.example` to `.env` and fill in your own Flashboard URL, admin token, dashboard ID, iframe origin, and row policy. Run `npm start`, then visit HOST_ORIGIN. No fixture files or project-relative secret paths are used.

The backend signs a short-lived dashboard session. Only its scoped URL reaches the browser. Renewal updates the existing iframe URL. The current renderer validates the new fragment token and preserves filters and expanded panels when the dashboard path is unchanged. The iframe origin must match the Flashboard server's PUBLIC_APP_URL.

This starter listens on loopback and uses a fixed policy for local integration. To embed in an existing application, move the `/api/session` handler into its authenticated backend, derive rowFilters from trusted user permissions, and mount the returned URL in your frontend. Never accept user-supplied row restrictions as authorization. Never bundle the admin credential into frontend code. Preserve credential rotation and TLS policies of your application.

The server must reach the database. Token Origin validation covers the iframe document's request origin. To restrict parent websites, separately set EMBED_PARENT_ORIGINS on the Flashboard service to include this host's origin. Tokens default to 15 minutes (SESSION_TTL_SECONDS accepts 10–3600). The host renews before expiry, deduplicates overlapping requests, retries transient errors at 1/2/4 seconds, and offers manual retry after repeated failure. Returning to a backgrounded tab checks expiry. Renewal updates the existing iframe URL. With the current renderer and an unchanged origin/dashboard path, filter values and expanded panels survive renewal. The renderer validates the new token, briefly hides prior content while validation is pending, and queries fresh data. A full page reload or navigation to a different dashboard still resets state. Click refresh to renew manually; reloading the host also creates a new session.

## Authoring a dashboard

The generated `authoring/` directory contains dataset, query, dashboard and embed-policy JSON examples plus a step-by-step guide. Start with [authoring/README.md](authoring/README.md), inspect your source catalog and replace all REPLACE\_\* values. The files do not create or modify source tables and do not assume the example reporting fields exist. Save the created dashboard ID before configuring this host.

## Configuration checklist

| Setting                  | Meaning                                                             |
| ------------------------ | ------------------------------------------------------------------- |
| FLASHBOARD_URL           | API address reachable from this backend                             |
| FLASHBOARD_IFRAME_ORIGIN | Browser-visible renderer origin, matching Flashboard PUBLIC_APP_URL |
| FLASHBOARD_ADMIN_TOKEN   | Backend-only credential; never exposed to the iframe                |
| FLASHBOARD_DASHBOARD_ID  | ID returned by dashboard creation                                   |
| FLASHBOARD_ROW_FILTERS   | Explicit JSON policy; `[]` permits all rows                         |
| HOST_ORIGIN              | Exact scheme/host/port used to open this starter                    |
| PORT                     | Loopback listening port, normally the port in HOST_ORIGIN           |

All three URL settings must be HTTP(S) origins with no credentials, path prefix, query or fragment (a final slash is accepted). PORT must be a decimal integer from 1 to 65535; SESSION_TTL_SECONDS must be 10–3600. The admin token must be 32–4096 printable ASCII characters without spaces. Malformed configuration stops startup and names the invalid setting without echoing its value. FLASHBOARD_ROW_FILTERS must be explicit JSON array syntax; the Flashboard API validates the individual filters against the saved dashboard when issuing a session.

After editing `.env`, restart this host. If session creation reports ORIGIN_MISMATCH, correct the renderer origin instead of weakening access controls. If the page reports HOST_DENIED, open the exact HOST_ORIGIN (localhost and 127.0.0.1 differ). If the iframe is blocked, inspect Flashboard's EMBED_PARENT_ORIGINS and reverse-proxy framing headers. A deployment in which the API and renderer are separate must configure both addresses intentionally.

## Acceptance

Open the dashboard, compare totals to a known scoped query, filter and clear a value, download CSV and inspect whether it is truncated, then refresh the session with a filter active. Confirm the same dashboard retains the filter. Test a different user/tenant through your authenticated backend before a public rollout. The fixed local policy is a starter, not an authentication system.

## Adapting session failures to your application's login

The browser adapter throws SessionRequestError for unsuccessful HTTP responses. The renewal controller retries network failures, HTTP 408/429 and HTTP 5xx at 1/2/4 seconds, then stops. Other HTTP errors (including 401/403) stop automatic retries immediately; tab visibility changes do not restart stopped retries. After restoring login or fixing configuration, the refresh button calls retry() to reset the failure budget. HTTP 401/403 additionally emit clearSession=true; the generated page removes the iframe URL so already displayed data is cleared. Custom hosts must handle this signal too. After access is restored, a fresh iframe session resets interaction state. Network/5xx failures do not clear the existing iframe; the renderer independently enforces token expiry on requests. An application logout should proactively remove its iframe without waiting for the next renewal request.

In your authenticated application, return 401 for a missing login and 403 for a denied policy, and adapt onStatus to your login/error interface. Keep session signing on the backend. The local starter has no application login and returns 502 for upstream signing failures; its upstreamStatus is diagnostic metadata, not the viewer's authentication status. Do not convert access failures into an unrestricted session. The controller's ready status means it obtained a session, not that iframe rendering or data queries have succeeded.

## Integrate an existing authenticated backend

[authenticated-session.mjs](authenticated-session.mjs) exports createAuthenticatedSessionHandler for frameworks that accept Web Request/Response objects. It is a backend-only adapter, not a login provider, and is not wired into the loopback starter server. Copy it into your application's backend and mount the returned handler only at your session endpoint. For a Node/Express-style framework, adapt its request/response through your framework's supported Web API bridge rather than passing IncomingMessage directly.

```js
import { createClient } from "@flash_board/client";
import { createAuthenticatedSessionHandler } from "./authenticated-session.mjs";

const admin = createClient({
  baseUrl: privateConfig.flashboardApiOrigin,
  token: privateConfig.flashboardAdminToken,
  timeoutMs: 10000,
});

export const POST = createAuthenticatedSessionHandler({
  hostOrigin: "https://your-app.example",
  authenticate: async (request) => appAuth.getVerifiedUser(request),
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
      allowedOrigins: [privateConfig.rendererOrigin],
      rowFilters,
    }),
});
```

privateConfig, appAuth and appPermissions are your application's existing services, not Flashboard APIs. authenticate must verify the real login/session and return null when absent; authorize must consult current server-side permissions and return null when denied. The tenant_id field is illustrative: register your actual authorization field in every chart dataset. For multiple dashboard endpoints, bind the selected report through trusted route configuration and check permissions in authorize; this example intentionally does not read dashboard IDs or row policies from browser JSON or query parameters.

The handler requires a same-origin browser POST, returns 401 for missing login, 403 for denied origin/access, 500 for a missing explicit policy, and a generic 503 on dependency exceptions. Every response is no-store. It forwards only the approved dashboardId/rowFilters and optional identity to issue and returns only url/expiresAt to the frontend. An explicit empty rowFilters adds no outer row restriction; without database or SQL identity isolation it grants all rows. The Flashboard API still validates the actual policy and dataset fields. Apply your framework's normal login/CSRF protections and request limits; this adapter supplies no session store, identity provider or rate limiter. Keep it and its admin client out of browser bundles. Reuse session.mjs in the frontend, including clearSession handling and explicit iframe clearing on logout.

### SQL datasets with identity parameters

For a saved SQL dataset declaring an identity parameter named `tenant`, return `identity: { [datasetId]: { tenant: access.tenantId } }` from your trusted `authorize` callback and forward `grant.identity` to `createEmbed` in `issue`. The key is the saved dataset ID. Derive the tenant from current verified membership; never read it from browser JSON. Use `rowFilters: []` only when the reviewed SQL or database policy already enforces the intended isolation. An outer filter cannot undo a SQL aggregate or JOIN that combined tenants.

For local preview only, add `FLASHBOARD_IDENTITY={"your-dataset-id":{"tenant":"your-tenant-id"}}` to the private `.env`. The generated fixed-policy server forwards this map. Saved chart user parameters may be overridden by viewers; authorization must use identity parameters. Signed identity values are readable by the bearer and must not contain secrets. The API rejects missing or wrongly sourced parameters.

Permission checks run when issuing each session. Removing an application login or permission prevents future issuance; it does not immediately revoke a bearer token already issued by Flashboard. That token remains bounded by its expiry and dashboard revision. Clear the user's iframe on logout, choose an appropriate short lifetime, and use dashboard-wide revokeEmbeds when the application intentionally needs to invalidate every session for that dashboard. Individual-token revocation is not implemented. Do not claim that clearing a browser frame revokes a copied token.

## Starter source license

The generated LICENSE preserves the MIT notice for Flashboard's starter code, including the backend/session adapters. Keep this notice when copying or distributing substantial portions of the starter. It describes the supplied Flashboard code; it does not change your existing application's license. The starter does not contain the separate Python connector engine extraction. Its Apache-2.0 license, notices and provenance remain with that server-side source distribution.

## Observe iframe queries

embed-events.mjs exports observeEmbed({frame,onEvent}) for browser use. The starter wires it before the first navigation and calls observer.navigate(session.url) from onSession. Each session gets a new notification channel; same-document renewal preserves filters. The host displays dashboard load and per-chart query progress separately from session expiration.

For an existing app, keep session signing in the authenticated backend and use the same browser wiring:

```js
import { observeEmbed } from "./embed-events.mjs";
const observer = observeEmbed({
  frame,
  onEvent(event) {
    // Update application UI. Events contain status/resource IDs, not data or tokens.
    updateAnalyticsStatus(event);
  },
});
// In the session controller's onSession callback:
observer.navigate(session.url);
// On logout or identity change:
observer.clear();
// On component/page teardown:
observer.stop();
```

Serve this module with your application's other browser assets. navigate accepts only HTTP(S) /embed/ID URLs with a token; never derive them from untrusted browser input. The observer validates the actual frame window, exact renderer origin, protocol version, per-session channel and increasing sequence. Do not use wildcard origin checks. Use HTTPS or localhost for browser crypto support.

Dashboard statuses are loading/loaded/error; loaded only acknowledges the authorized definition. Chart statuses are loading/success/error with chartId/requestId. New filters, pages, retries and sessions create new request IDs. Discard old request state when a chart starts again; cancelled/superseded requests need not finish. Completion means the query returned, not that rendering or every chart finished. Notifications never grant permissions and must not trigger fallback to admin credentials. The module sends no commands to the iframe. Missing notifications from an old/blocked renderer are not success; no replay or delivery guarantee is provided.

### Date control notifications

With a renderer supporting date controls, the observer also reports `kind: "calendar"`, `status: "changed"` and `activeCount` (integer 0–5). The count describes applied controls, not completed chart queries. No date values, filters or data are included. The starter shows this separately from chart progress and clears it while a dashboard loads or fails. The same origin, source-window, session-channel and sequence checks apply.

Declared comparison controls use the same calendar notification channel and count. Their current range/baseline selections stay inside the renderer; the host receives no selected dates. Apply changes both periods together, and same-dashboard renewal retains the selection.

FlashBoard supports shared dimension controls: declare dashboard `filters[].targets` with chart IDs and registered source fields, then send the logical control key when querying/exporting. Chart clicks and inputs use the same selection, unaffected charts retain results, and renewal keeps selections when bindings are unchanged. Keep host row policies on actual dataset fields; mappings never rewrite them.

The renderer includes local selection history for applied dimension/date/comparison controls. Undo/Redo and Reset all use the current session; renewal preserves the history when definitions are unchanged. No extra host endpoint or event protocol is needed. Clear/remount the iframe on logout or identity changes, and test CSV after undoing a selection.

With a matching 0.4.0 renderer/service, declared category drill and source-row tables require no additional host endpoint. Keep the same scoped session path, test tenant-scoped CSV after drilling and renewal, and clear/remount on identity changes. Drill paths share Undo/Redo; renewal preserves the path but resets table paging.

Charts can opt into result explanations with `showExplanation: true`; the renderer uses the existing query endpoint and session. Review published metric descriptions/source names, verify explanations after filters and renewal, and distinguish query completion from unknown source freshness. No additional host privilege is required.

### Limit viewer operations

Set `FLASHBOARD_VIEWER_PERMISSIONS='{"filters":true}'` in the private local environment for filterable summaries. An empty object fixes the view. For signed-in users derive `permissions` in the backend and forward the grant when issuing the embed. Omit it only when you intend to retain the existing dashboard policy. Restrict sensitive data in the dataset and tenant policy even when export is disabled.

### Let your application control the iframe

The generated server signs the configured host origin. **Refresh data** reruns chart queries and **Refresh session** renews access. To show a text filter named `market` in the host toolbar, include `{"filters":true,"stateControls":["market"]}` in your private viewer policy. Replace `market` with a declared field. Filter read-back is disabled unless explicitly granted. Use the observer's `setState({version:1,filters,dates})` for a single undoable update from an existing toolbar.

## Order actions and private links in 0.3.1

Use the [iframe integration guide](https://flashboard.mintlify.site/embedding#open-an-order-from-a-dashboard-row) for signed `openOrder` actions and private bookmarks. Your application supplies the order endpoint, verified login and per-user view store. Check the first query after restoring and test a different account.
