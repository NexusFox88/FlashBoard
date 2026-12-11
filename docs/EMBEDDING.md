# Embed in your application

## Start with a complete login example

If you want a runnable application instead of assembling callbacks, generate the OIDC host:

```sh
npx --yes @flash_board/cli@0.1.3 init-oidc analytics-app
```

The generated `README.md` walks through your identity provider, callback URL, private credentials and tenant grants. The host implements authorization-code login with PKCE, verified ID tokens, HttpOnly application sessions, permission checks on every renewal, and sign-out. It uses the same iframe integration described below.

Start with [Your first dashboard](FIRST_DASHBOARD.md) to obtain a working service and dataset without editing deployment configuration. Copy that example's private `host/.env` into your new application, stop the preview host, then follow the generated guide to add your real OIDC provider. Identity-provider credentials and user permissions necessarily come from your own application; the example does not invent them.

The application maps verified **issuer + subject** to `tenant_id` in its private `permissions.json`. An authenticated user without a grant gets no dashboard session. A browser-supplied tenant, dashboard ID or empty row filter never replaces server policy.

The host uses a bounded in-memory login store. For a replicated deployment, replace it with a shared expiring session store. Previously issued embed capabilities expire according to their TTL; logging out does not retroactively revoke every copied capability. See the generated guide for deployment details.

Add a saved dashboard to your product using an iframe. Your backend authenticates the viewer and requests a short-lived session; the browser displays the authorized result.

## Before you start

You need a running FlashBoard service, a saved dashboard and an application with a backend. Complete [your first dashboard](FIRST_DASHBOARD.md) for a local preview. Production customer access also needs your application's existing login and permissions.

Use an iframe when you want a separate analytics view that works in any web framework. Use the [React component](reference/REACT.md) when you want to render within your React component tree.

## 1. Generate the integration files

In your application project:

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.1.3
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

Install `@flash_board/client@0.1.3` in your backend and copy `authenticated-session.mjs` there. Mount the following handler at `/api/analytics/session` using a framework that accepts Web `Request` and `Response` objects:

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
