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

## Diagnose the symptom

- If the browser refuses to display the frame, check the service’s frame ancestors policy and the host’s frame sources.
- If the frame loads but a chart fails, compare the query request’s Origin with the renderer list. Check expiry and dashboard revision.
- If the chart works but the toolbar times out, confirm the parent was authorized as the controller and [check capabilities](iframe-events.md).

Keep the list explicit in each environment. Origins do not establish the user's tenant. Verify the login before [issuing a session](create-embed-session.md).
