# @flash_board/client

TypeScript SDK for embedded analytics. Issue dashboard sessions on your backend and query authorized metrics from your app.

[Working example](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/) · [Install FlashBoard](https://flashboard.mintlify.app/installation) · [Source](https://github.com/NexusFox88/FlashBoard)

[FlashBoard](https://nexusfox88.github.io/FlashBoard/) · [Test two tenants in one iframe](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/)

Typed ESM client for the FlashBoard HTTP API. Use it from your own coding agent, trusted application backend or scoped browser renderer. It has no model runtime or database driver. Install the matching @flash_board/schema archive together with this package from a verified release bundle; registry installation is `npm install @flash_board/client@0.4.2`.

## Trusted backend: issue an embed session

```ts
import { createClient, type Filter } from "@flash_board/client";

const admin = createClient({
  baseUrl: serverConfig.flashboardApiOrigin,
  token: serverConfig.flashboardAdminToken,
  timeoutMs: 30000,
});

// Both the dashboard permission and row policy come from your authenticated
// application backend, not directly from request JSON or URL parameters.
async function issueSession(
  dashboardId: string,
  authorizedRowFilters: Filter[],
) {
  return admin.createEmbed(dashboardId, {
    expiresIn: 900,
    allowedOrigins: [serverConfig.rendererOrigin],
    rowFilters: authorizedRowFilters,
  });
}
```

serverConfig represents your application's private configuration, not a built-in SDK object. Authenticate the caller and authorize the selected dashboard before calling this function. Every chart dataset must expose fields used in the row policy. An explicit empty rowFilters array grants access to every row available to the saved query. The returned token and url are temporary bearer credentials: return only what the authorized frontend needs and do not log them.

For iframe embedding, rendererOrigin is the iframe document's origin. For direct React/custom browser rendering, it is the consuming application's origin. Parent iframe framing is controlled separately by the service's EMBED_PARENT_ORIGINS policy. Keep the admin client and database credentials out of frontend bundles.

## Scoped viewer

```ts
import { createClient } from "@flash_board/client";

const viewer = createClient({
  baseUrl: apiOrigin,
  token: () => currentSession.token,
});
const dashboard = await viewer.getDashboard(dashboardId);
const result = await viewer.queryChart(dashboardId, chartId, [
  { field: "country", op: "eq", value: "CN" },
]);
```

apiOrigin, currentSession and saved IDs are application-owned values; country is illustrative and must be an exposed field. The token getter is synchronous and called for each request. It does not obtain or renew a session. Your authenticated backend must renew before expiresAt; the application updates its stored session. The browser supplies Origin automatically. Do not try to override it in browser JavaScript.

For a trusted Node-side scoped verification, explicitly supply the renderer Origin through the optional fetch transport. Node does not automatically send a browser Origin:

```ts
const viewer = createClient({
  baseUrl: apiOrigin,
  token: scopedSession.token,
  fetch: (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Origin", rendererOrigin);
    return fetch(url, { ...init, headers });
  },
});
```

Scoped clients can read their saved dashboard, query its charts and export those results. Direct query(), catalog discovery and authoring require administrator authorization. Interactive filters are combined with saved and signed restrictions; they do not replace them. getDashboard uses POST so same-origin browser calls carry the Origin required by scoped authorization.

## Agent authoring sequence

Use listConnectors/getConnectionConnector and catalog to discover actual support and fields. For a new source, createConnection registers it; call testConnection and catalog separately and retain the saved ID if a later step fails. Unlike the CLI connect command, the SDK's createConnection does not orchestrate these follow-up steps or return a setup-resume wrapper.

Register explicit datasets with createDataset, inspect drift with checkDataset, then validateQuery and run a bounded query. validateDashboard preflights a definition before createDashboard. Preflight does not execute SQL, prove database availability or reserve metadata. No public raw-SQL endpoint exists. Capabilities=null means unknown support, so verify the needed operation against the actual source.

For updates, pass a complete DashboardInput, excluding saved response fields id/createdAt/updatedAt. Protect against overwriting a concurrent edit using the observed revision:

```ts
await admin.updateDashboard(dashboardId, editedDefinition, {
  expectedRevision: previouslyReadDashboard.updatedAt,
});
```

Inspect current state after a conflict rather than blindly replaying. Dashboard edits and revokeEmbeds invalidate old sessions; issue replacements only after checking current permissions. Dataset/connection changes can also revoke affected sessions. Deletes remove FlashBoard metadata, not database tables, and reject resources still in use.

## Errors, deadlines and exports

ApiError exposes status, code and details, plus validated validationIssues/databaseFailure accessors for those error families. A network error has status=0 and code=NETWORK_ERROR; malformed JSON responses use INVALID_RESPONSE. Do not dump whole error objects or details into public logs without review. Errors from your own token getter or other application code are not necessarily ApiError.

The client does not automatically retry requests. Set optional timeoutMs to an integer from 1 to 300000 to bound response headers and JSON body reading; omission retains the existing transport-default behavior. Each request gets a fresh deadline. Expiration returns ApiError with status=0 and code=REQUEST_TIMEOUT. Invalid settings fail client creation with INVALID_CLIENT_OPTIONS. A custom fetch transport must honor the provided AbortSignal. Other transport failures remain NETWORK_ERROR. A timeout does not prove that a write was not committed. Inspect saved resources before retrying creates or updates. Never fall back to an administrator token when a viewer request fails.

exportChart returns CSV content and metadata in memory; it does not write a file. Check truncated before treating the result as complete. It applies the same saved query, filters, paging and signed restrictions as queryChart. Text formula prefixes are neutralized for spreadsheet safety. Use queryChart JSON when exact original text/type fidelity is required.

Match the client and service versions. Your backend handles customer authentication. Use scoped service credentials and run one writer per metadata directory. Test compatibility before upgrading either component.

## New in 0.2.2

Use `client.createDraftEmbed(draftId, options)` from an authenticated backend. Send only the signed review URL to the authorized browser. See [draft review](https://flashboard.mintlify.app/releases#review-the-draft-in-your-app) and [comparison drill](https://flashboard.mintlify.app/drilldown#compare-the-rows-behind-two-periods).

## Control an embedded dashboard from a browser

Version 0.4.2 exposes a browser-only entry. Issue the session on your backend with the host's exact `controlOrigin` and the renderer's `allowedOrigins`. Keep the session URL in memory.

```js
import { createDashboard } from "@flash_board/client/embed";

const controller = createDashboard({ frame, session });
const unsubscribe = controller.on("chart", handleQueryStatus);
await controller.ready();
await controller.refresh();
```

The refresh promise acknowledges the command. Report completion using chart events. On renewal pass the new URL to `controller.navigate(url)`. On unmount call `unsubscribe()` and `controller.destroy()`. Previous renderers support notifications only and a readiness wait rejects with `UNSUPPORTED_PROTOCOL`.

Use `controller.setState({version: 1, filters: {market: "US"}, dates})` for a single undoable update. Use `setFilters`, `setDateRange` or `setComparison` for one change. The signed session must allow the operation. With `stateControls` or `statePaths` explicitly granted, check for `getState` in the ready capabilities, then call `getState()` or subscribe to `stateChanged`. State includes only granted selections.

Use `controller.on("action", handler)` for an explicitly authorized `openOrder` action in 0.4.2. The callback receives the action name and `payload.orderId`. Verify access on your server before routing. Unsubscribe on logout. See the [order example](https://github.com/NexusFox88/FlashBoard/tree/v0.4.2/examples/order-link).

Save a [private view](https://github.com/NexusFox88/FlashBoard/tree/v0.4.2/examples/bookmarks) with `await controller.getBookmark()` when readiness includes `bookmarkFingerprint`. Give the authorized record to `createDashboard({ frame, session, bookmark })` with a fresh session. A stale view must prompt the user before loading default data.

With matching packages, `analyticsCatalog(dashboardId)` lists the explicitly signed semantic scope. Use `queryAnalytics(dashboardId, query, { signal })` for custom rendering. Keep mandatory restrictions in the model and signed session. The query starts from the semantic view, independently of chart-specific filters. See the [JavaScript and React example](https://github.com/NexusFox88/FlashBoard/tree/main/examples/analytics).
