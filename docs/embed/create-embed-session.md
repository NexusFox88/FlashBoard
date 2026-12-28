# Create an embed session

`POST /api/dashboards/:id/embed` · Server only · `embeds:write` on the dashboard’s data connections.

Use a short-lived session when a signed-in user opens a chart. Resolve their dashboard, role and tenant on your backend. Reject missing membership before calling FlashBoard. Keep the issuer credential in the server environment.

## Choose what the viewer can do

| Input            | How to choose it                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `allowedOrigins` | Required. Supply 1–20 exact HTTP(S) origins. Use the renderer origin for an iframe and the application origin for direct browser requests. |
| `controlOrigin`  | Set the exact parent origin for cross-window controls. Also configure the deployment’s [parent policy](allowed-origins.md).                |
| `expiresIn`      | Integer seconds from 1 to 3,600. The default for a published dashboard is 900.                                                             |
| `rowFilters`     | Up to 30 filters. Derive these from verified membership and confirm that each dataset can enforce them.                                    |
| `permissions`    | Set explicitly. Use `{}` for a fixed summary. Grant an analytics view separately for a custom query.                                       |
| `accessKey`      | Opaque key, 1–128 characters. Assign a different key for each login and grant type when grants must coexist.                               |
| `quotaKey`       | Opaque key, 1–128 characters. Groups query capacity. It cannot grant data access.                                                          |
| `identity`       | Server-supplied values for declared identity parameters, up to 50 fields. See [SQL authoring](../SQL_AUTHORING.md).                        |

**Before issuing a grant**, reject a missing membership on your backend. Never translate an account selector in the request body directly into a row policy.

## Issue a summary-only grant

Install `@flash_board/client@0.8.1`. Supply the FlashBoard service origin without `/api`. This example assumes the registered table contains a text column called `tenant`.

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

## Check the response

HTTP 200 carries a JSON object. The opaque values below are illustrative. The token in the URL fragment is a bearer secret.

```json
{
  "sessionId": "22222222-2222-4222-8222-222222222222",
  "expiresAt": "2026-04-15T12:05:00.000Z",
  "url": "https://analytics.example.com/embed/sales#token=REDACTED",
  "token": "REDACTED"
}
```

The iframe and direct-query examples use different credentials. The summary grant above deliberately lacks custom analytics access. Calling `analytics/catalog` with it should return `403 ANALYTICS_DENIED`. To let a viewer choose a metric, issue a [separate analytics grant](analytics-catalog.md).
