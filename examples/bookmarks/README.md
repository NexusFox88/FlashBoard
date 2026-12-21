# Return to a private view

Use this example with matching development builds of the client, renderer and server. A buyer looking at US orders should return to the same US total after opening an order. A finance analyst can save the exact previous-period drill behind a comparison. Your application owns login and storage.

## Set up the host

Use `better-sqlite3` in your server alongside `@flash_board/schema`. Import [store.mjs](store.mjs) on the server only. Keep the database outside the web root. Protect the write route with your existing CSRF checks and a small request body limit. The example stores up to 64 KiB per selection. Apply your application's retention and deletion rules.

```js
import Database from "better-sqlite3";
import { privateBookmarks } from "./store.mjs";

const views = privateBookmarks(new Database(privateDatabasePath));

// In the host's POST /api/views handler, after login and dashboard access checks
const ref = views.save(principal, dashboardId, req.body);
res.set("Cache-Control", "no-store").json({ ref });
```

For every read, look up the principal again using your login system. Pass the application's stable string `userId` and `tenantId`. The host determines the authorized dashboard ID. Reject an expired or revoked principal and a missing grant before loading a view or issuing a new session. Return a generic 404 when the reference is missing or belongs to another user, tenant or dashboard.

```js
// In the host's GET /api/views/:ref handler
const bookmark = views.load(principal, dashboardId, req.params.ref);
res.set("Cache-Control", "no-store");
if (!bookmark) return res.sendStatus(404);
return res.json(bookmark);
```

## Save and reopen

Use the browser client with your authenticated API helper. The helper below is expected to reject non-success responses, parse JSON and include the application's CSRF header for POST. Keep the iframe's signed origin and tenant policy in effect.

```js
async function saveView(board) {
  const { ref } = await api.post("/api/views", await board.getBookmark());
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("view", ref);
  history.replaceState(null, "", url);
}
```

Before enabling **Save view**, check `(await board.ready()).bookmarkFingerprint`. The signed grant and any dashboard cap must allow every visible control in `stateControls` and grant `statePaths` when drill paths are available. A partial state is unsafe to restore. Ask for only the permissions approved for that viewer.

```js
import { createDashboard } from "@flash_board/client/embed";

async function openView(frame) {
  const ref = new URL(location.href).searchParams.get("view");
  const bookmark =
    ref === null
      ? undefined
      : await api.get("/api/views/" + encodeURIComponent(ref));
  const session = await api.post("/api/analytics/session");
  const board = createDashboard({ frame, session, bookmark });
  try {
    await board.ready();
    return board;
  } catch (error) {
    board.destroy();
    throw error;
  }
}
```

When leaving the route, detach the iframe from the document before calling `board.destroy()` so clearing the frame does not interfere with browser history. Dispose of the controller on logout. On failure, leave the view closed. Offer **Open default view** as an explicit action that removes the reference and requests a new session. Never retry automatically without the bookmark. On a normal token renewal for an already open view use `board.navigate(freshSession.url)` to keep unsaved interactions.

## Verify the return trip

Follow [test setup](../../docs/TESTING.md). Run `npx tsx --test tests/bookmarks.test.ts tests/host-control.test.mjs` and `npm run test:browser -- --grep G05` with the SQL compiler configured. Check that the first trend query carries the saved market, dates and previous-period drill. Change accounts and retry the reference. The host should deny access before issuing a session. Re-run with a filter removed and confirm the iframe makes no default query.
