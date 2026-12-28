# Configure iframe and React origins

Three origins matter when an application at `https://app.example.com` embeds a service at `https://bi.example.com`. An origin contains the scheme, host and any non-default port. Leave out the path.

| Setting                        | iframe                             | Direct React |
| ------------------------------ | ---------------------------------- | ------------ |
| Session `allowedOrigins`       | BI renderer origin                 | App origin   |
| Session `controlOrigin`        | App origin for host commands       | Omit         |
| Service `EMBED_PARENT_ORIGINS` | Allow the app to frame the service | No iframe    |

```ts
import type { FlashboardClient } from "@flash_board/client";

export function controlledFrame(
  issuer: FlashboardClient,
  id: string,
  verifiedTeam: string,
) {
  return issuer.createEmbed(id, {
    allowedOrigins: ["https://bi.example.com"],
    controlOrigin: "https://app.example.com",
    rowFilters: [{ field: "tenant", op: "eq", value: verifiedTeam }],
    permissions: {},
    expiresIn: 300,
  });
}
```

## Why does React report a network error after logout?

With a direct cross-origin request, the service checks the viewer grant before allowing the calling origin to read a response. If the grant has expired or was revoked, the server can return HTTP 403 while the browser hides the response. The viewer SDK then reports status `0`. A successful OPTIONS preflight only covers the proposed method and headers.

1. Remove the old rows. Check the current login and membership on your backend before requesting another grant.
2. Inspect the request in the browser’s Network panel and correlate the request with your service logs. A status of `0` alone cannot distinguish an expired grant from an unreachable service.
3. Check the exact origin, including scheme and port. An iframe hosted by the service normally sends its own renderer origin. A direct React query sends the app origin.
4. For a repeatable check, [run the HTTP clients](viewer-http.md). They can inspect the actual 403 after revocation. Keep the issuer credential on the backend and never log the viewer URL or token.

Do not widen the origin list or replay an old grant to recover a failed login. Once the backend confirms access, issue a fresh session for the current account.

## Diagnose the symptom

- If the browser refuses to display the frame, check the service’s frame ancestors policy and the host’s frame sources.
- If the frame loads but a chart fails, compare the query request’s Origin with the renderer list. Check expiry and dashboard revision.
- If the chart works but the toolbar times out, confirm the parent was authorized as the controller and [check capabilities](iframe-events.md).

Keep the list explicit in each environment. Origins do not establish the user's tenant. Verify the login before [issuing a session](create-embed-session.md).

## Diagnose the failing layer

Use the browser’s network panel on a development dashboard. Avoid copying complete signed URLs into tickets.

1. **The frame itself is blocked.** Inspect the renderer document’s `Content-Security-Policy` and the host’s frame policy. A parent allowed to send commands still needs permission to frame the document.
2. **The document loads but chart reads fail.** Inspect the request’s actual `Origin`. A different port counts as a different origin. Compare it with the server-issued allowlist.
3. **Rows render but host controls do nothing.** Check the signed `controlOrigin` against the parent window and subscribe before navigation. See [iframe events](iframe-events.md).

A useful negative test is to keep the grant unchanged and send a catalog request from a second development origin. The [HTTP example](viewer-http.md) can observe `403 ORIGIN_DENIED` directly.
