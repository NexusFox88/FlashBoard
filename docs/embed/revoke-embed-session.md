# Revoke an embed session

`POST /api/dashboards/:id/embed/sessions/revoke` · Server only · Requires a bootstrap credential or `embeds:write` with access to the dashboard’s connections.

End access to one open viewer without interrupting other customers. Use this when a team removes a member, a user signs out, or a short-lived server query finishes.

## Choose exactly one target

| JSON field  | Effect                                                                    |
| ----------- | ------------------------------------------------------------------------- |
| `sessionId` | The single UUID returned by [createEmbed](create-embed-session.md)        |
| `accessKey` | Existing sessions for this login key on the dashboard, including renewals |

```ts
import type { FlashboardClient } from "@flash_board/client";

export async function closeLogin(
  issuer: FlashboardClient,
  dashboardId: string,
  loginKey: string,
) {
  const result = await issuer.revokeEmbedSessions(dashboardId, {
    accessKey: loginKey,
  });
  return result.revoked;
}
```

For a one-off server query use `await issuer.revokeEmbedSessions(dashboardId, { sessionId })` inside a finally block. The response returns `dashboardId` and the number revoked. Repeating a completed request returns zero. Never accept a target straight from a browser.

## Handle a logout race

1. Mark the application login inactive and stop issuing new sessions. Remove the iframe or clear the React state.
2. Revoke existing sessions. Retry failures from the backend. Revocation alone does not prevent later issuance.
3. If an in-flight issuance finishes after logout, revoke its session ID before returning any credentials.
4. Replay the previous viewer request with the original renderer origin. Expect 403. A separate authorized customer should still succeed.

[Run the two-tenant replay](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/). Revocation prevents future reads. It cannot recall data already delivered. The dashboard-wide `POST /api/dashboards/:id/embed/revoke` affects other viewers too.

## Interpret the count

HTTP 200 returns `{"dashboardId":"sales","revoked":1}` for one active match. Repeating the same single-session request can return `revoked: 0`. A zero count alone cannot establish that you targeted the right grant.

Keep a second authorized test viewer open. Replay the first viewer’s [catalog request](viewer-http.md) from its original origin and expect 403. The second viewer should still succeed. Use fresh grants with different access keys for this test. A dashboard-wide revoke would invalidate both.
