# Create an embed session

`POST /api/dashboards/:id/embed` · Server only · `embeds:write` on the dashboard’s data connections.

Use a short-lived session when a signed-in user opens a chart. Resolve their dashboard, role and tenant on your backend. Reject missing membership before calling FlashBoard. Keep the issuer credential in the server environment.

## Issue a summary-only grant

Install `@flash_board/client@0.5.0`. Supply the FlashBoard service origin without `/api`. This example assumes the registered table contains a text column called `tenant`.

```ts
import { createClient } from "@flash_board/client";

export async function issue(
  service: string,
  issuerToken: string,
  dashboardId: string,
  verifiedTeam: string,
  loginKey: string,
  rendererOrigin: string,
) {
  const issuer = createClient({ baseUrl: service, token: issuerToken });
  return issuer.createEmbed(dashboardId, {
    expiresIn: 300,
    allowedOrigins: [rendererOrigin],
    rowFilters: [{ field: "tenant", op: "eq", value: verifiedTeam }],
    accessKey: loginKey,
    permissions: {},
  });
}
```

Use an opaque, server-generated login key for revocation. Session lifetime is in seconds, from 1 to 3600. The empty permissions object limits this viewer to fixed summaries. See [export permissions](export-permissions.md) before enabling downloads.

## What to send back

The result contains `sessionId`, `url`, `token` and `expiresAt`. Keep a server-side reference for [revocation](revoke-embed-session.md). Respond with `Cache-Control: private, no-store`. For iframe rendering return the URL and expiry. For React pass the scoped token through the authenticated endpoint. Avoid logging either credential.

If the page loads but its chart requests fail, check [renderer and parent origins](allowed-origins.md). Recheck membership on [renewal](renew-embed-session.md).
