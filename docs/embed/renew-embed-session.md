# Renew an iframe session

To keep a dashboard open beyond its initial lifetime, ask your authenticated backend for a new [embed session](create-embed-session.md). The backend must recheck current access, row policies and the intended dashboard before issuing another grant. FlashBoard does not need the user's application password or a refresh token.

```ts
import type { DashboardController } from "@flash_board/client/embed";

export async function renew(
  controller: DashboardController,
  signal: AbortSignal,
) {
  const response = await fetch("/api/analytics/session", {
    method: "POST",
    cache: "no-store",
    signal,
  });
  signal.throwIfAborted();
  if (!response.ok) {
    controller.clear();
    throw Error("Viewer access unavailable");
  }
  const next = await response.json();
  signal.throwIfAborted();
  controller.navigate(next.url);
  return next.expiresAt;
}
```

The host implements this route and protects it against cross-site requests. Schedule renewal ahead of `expiresAt`, allow only one in-flight request and cancel it on logout. Clear the frame on transport errors or invalid responses. Do not log the returned URL.

## Should the filters survive?

For the same login and dashboard, renewal preserves compatible selections. For a customer change, destroy the old controller and revoke the previous access key before mounting the next customer. Never reuse a bookmark across tenants.

Reproduce both paths with the [authenticated host example](../EMBEDDING.md). A refresh command reruns a query with the current token. It cannot extend that token’s lifetime.

## Handle two renewals racing

Suppose renewal A starts for one workspace, then the user switches accounts. Abort A and invalidate its local generation before requesting B. If A finishes after B, drop it even if its expiry is later. A future expiry says nothing about the active login.

| Outcome                          | Host action                                                                |
| -------------------------------- | -------------------------------------------------------------------------- |
| Same account, valid replacement  | Navigate the current controller and schedule one new timer.                |
| Logout, account change or denial | Cancel the timer, clear the frame and close the old access on the server.  |
| Network failure                  | Keep the frame clear. Retry only while the same login is still authorized. |

Wrap the helper above in your host’s error handler. A rejected `fetch` or invalid JSON throws before a successful navigation. The caller must clear the affected frame on those paths.
