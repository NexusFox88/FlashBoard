# Enforce tenant row filters

A customer filter changes the view. A server-issued row policy defines which records the customer can query. Use both when a SaaS customer can browse markets within one tenant.

## Map one login to one team

The [Supabase example](https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/) uses two independent data paths.

| Path                   | Identity                 | Enforcement                                    |
| ---------------------- | ------------------------ | ---------------------------------------------- |
| Supabase Data API      | User JWT                 | PostgreSQL policies read the verified user ID  |
| FlashBoard saved chart | Read-only reporting role | Backend-issued tenant filter on viewer queries |

In the fixture, the reporting role is deliberately allowed to read both teams’ orders. A missing viewer filter would expose other teams’ data. The database connection never takes on the browser’s Supabase identity.

```ts
import type { FlashboardClient } from "@flash_board/client";

export function issueForMember(
  issuer: FlashboardClient,
  id: string,
  team: string | null,
  origin: string,
) {
  if (!team) throw Error("No current membership");
  return issuer.createEmbed(id, {
    allowedOrigins: [origin],
    rowFilters: [{ field: "tenant", op: "eq", value: team }],
    expiresIn: 60,
    permissions: {},
  });
}
```

Here `team` comes from an authenticated membership lookup. If users can switch organizations, resolve and verify the requested organization before issuance. Deny ambiguous or missing memberships. For data spread over multiple datasets, validate restrictions against every relevant source and test the resulting totals.

## Prove the boundary

Run the [starter](https://github.com/NexusFox88/FlashBoard/tree/main/examples/supabase). Under the same US display filter, Ada must see 2,600 and Ben 5,200. Cam gets 403. Remove Ada’s membership and repeat the read. The handler rechecks on each request. For long-lived viewers also [revoke the old login grants](revoke-embed-session.md). Test exports and detail access separately.

## Test a filter that both customers share

Give both customers rows for the same country and use distinct amounts. A test with disjoint countries could pass accidentally even when the host sends only a country filter. Compare the same selection as Ada and Ben, clear it, then repeat against the export endpoint.

For a second dataset with a different tenant column, verify the policy mapping before publishing it alongside the first. If you cannot express the same boundary, keep that dataset off the shared dashboard. Do not ship both customers’ rows and hide the other customer in React.
