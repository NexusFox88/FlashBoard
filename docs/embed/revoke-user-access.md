# Remove a customer's dashboard access

When an administrator removes a user from a team, two systems are involved. The application controls future login and membership checks. FlashBoard can [invalidate previously issued viewer sessions](revoke-embed-session.md).

## Revoke all affected logins

Keep a private mapping of user, tenant, dashboard and opaque login key. Include every active device. Stop new issuance for the affected membership first. Queue each affected dashboard and login pair for revocation. Retain failed targets for retry.

```ts
import type { FlashboardClient } from "@flash_board/client";

export async function removeGrants(
  issuer: FlashboardClient,
  targets: { dashboardId: string; accessKey: string }[],
) {
  for (const { dashboardId, accessKey } of targets) {
    await issuer.revokeEmbedSessions(dashboardId, { accessKey });
  }
}
```

Invoke this from the server after committing the membership change. Repeating a completed target is safe. A late response from an issuance already in progress must be revoked before delivery. The host should clear visible results as soon as it receives the change.

## Verify three different outcomes

| Attempt                                                  | Expected outcome                  |
| -------------------------------------------------------- | --------------------------------- |
| Removed member asks your app for a fresh grant           | Host denies                       |
| Removed member replays a prior token against FlashBoard  | Viewer request returns 403        |
| Authorized user in another team opens the same dashboard | Their own totals remain available |

The [two-tenant sample](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/) exercises old grants. The [Supabase starter](https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/) separately verifies the next read after membership deletion. Neither example provides a push notification service.

## Recover from partial failure

If the membership update commits but FlashBoard is unavailable, keep new grants blocked. Retain the affected dashboard and opaque key references on the server. Retry revocation for each affected login and verify the old token from a permitted origin before closing the incident.

Remember that a custom chart and an iframe may use different access keys. Removing only one leaves the other usable until its own revocation or expiry. No server can retract a CSV that a viewer already downloaded.
