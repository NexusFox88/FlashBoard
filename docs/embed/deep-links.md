# Link to a private dashboard view

A support user opens an order and wants to return to the filtered dashboard. Save a bookmark before leaving, then place a random reference in the application URL. Keep the selection data, login credentials and iframe URL out of browser history.

```ts
import type {
  DashboardController,
  ViewerBookmark,
} from "@flash_board/client/embed";

export async function save(
  controller: DashboardController,
  persist: (bookmark: ViewerBookmark) => Promise<string>,
) {
  if (!(await controller.ready()).bookmarkFingerprint) return null;
  const reference = await persist(await controller.getBookmark());
  return "/reports?view=" + encodeURIComponent(reference);
}
```

Your backend implements `persist`. Bind the record to the user, tenant and dashboard. Authenticate every lookup, recheck access and issue a fresh session. Supply the authorized bookmark to `createDashboard({frame, session, bookmark})`.

Test by copying the reference to a second tenant. The host should deny the lookup before issuing any viewer token. If the original dashboard has changed and the controller reports `BOOKMARK_INVALID`, offer an explicit return to the default view. A saved selection can show different values after the underlying data changes.

[Run the SQLite bookmark host](https://github.com/NexusFox88/FlashBoard/tree/v0.6.0/examples/bookmarks) or review the [full integration sequence](../EMBEDDING.md#return-to-the-same-view-after-closing-an-order).
