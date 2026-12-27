# @flash_board/client

Query embedded analytics from TypeScript. Issue scoped sessions on your server, render rows in your app and trace a result by request ID.

[Choose an integration](https://nexusfox88.github.io/FlashBoard/#start) · [Query a saved metric](https://flashboard.mintlify.app/query-analytics) · [0.8.1 upgrade guide](https://flashboard.mintlify.app/upgrade)

[Try the chart and table](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/) · [Download the Next.js project](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz) · [Expected results](https://nexusfox88.github.io/FlashBoard/next-postgres.json)

Connect authorized results to a working UI. [Explore four React templates](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Browse source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Query revenue once for two views

```sh
npm install @flash_board/client@0.8.1
```

Use a browser viewer session whose dashboard and grant both allow the semantic view, revenue metric and country dimension. The [Next.js Route Handler](https://github.com/NexusFox88/FlashBoard/blob/main/examples/next-postgres/app/api/viewer/route.js) returns these four values for the custom view.

```ts
import { createViewerClient } from "@flash_board/client/viewer";

type Viewer = {
  baseUrl: string;
  token: string;
  dashboardId: string;
  viewId: string;
};

export async function sales(viewer: Viewer, signal?: AbortSignal) {
  const client = createViewerClient({
    baseUrl: viewer.baseUrl,
    token: viewer.token,
  });
  const catalog = await client.analyticsCatalog(viewer.dashboardId, { signal });
  if (
    catalog.viewId !== viewer.viewId ||
    !catalog.metrics.some((m) => m.id === "revenue") ||
    !catalog.dimensions.includes("country")
  )
    throw Error("Revenue unavailable");
  const result = await client.queryAnalytics(
    viewer.dashboardId,
    {
      viewId: viewer.viewId,
      metrics: ["revenue"],
      dimensions: ["country"],
      orderBy: [{ field: "country", direction: "asc" }],
    },
    { signal },
  );
  if (
    result.truncated ||
    !result.columns.includes("revenue") ||
    !result.columns.includes("country")
  )
    throw Error("Incomplete result");
  return result.rows;
}
```

Keep these rows in the parent view and pass them to ECharts, Recharts or a table. Discard rows and cancel pending work on logout or tenant change. In the downloadable fixture, Acme sees GB 1,400 and US 2,600. Switching the renderer adds zero browser queries. Switching accounts loads Beta's 9,000.

## Issue a dashboard session on your backend

For a saved dashboard without custom queries, use an issuer with embed permissions. Resolve the authorized dashboard, tenant and origin from trusted server configuration and current membership.

```ts
import { createClient } from "@flash_board/client";

export function issue(
  baseUrl: string,
  issuer: string,
  dashboardId: string,
  tenant: string,
  appOrigin: string,
  accessKey: string,
) {
  return createClient({ baseUrl, token: issuer }).createEmbed(dashboardId, {
    accessKey,
    expiresIn: 300,
    allowedOrigins: [appOrigin],
    rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
  });
}
```

This example allows direct rendering from the application origin. For an iframe, allow the renderer origin and configure the parent origin separately. Headless queries require an explicit analytics grant. Use separate access keys for different grants, and revoke both on account changes. [Test revocation](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/).

## Integration checklist

- Keep database credentials and issuer tokens on the server. Forward only the viewer fields your component needs. Return private, non-cacheable responses.
- Use `analyticsCatalog` to discover permitted fields, `queryChart` for a saved chart and `queryAnalytics` for a governed query. The browser sets Origin automatically.
- Set `timeoutMs` for a client deadline. On access denial, clear stale data and recheck membership before requesting a new grant.
- For [ready-made React components](https://www.npmjs.com/package/@flash_board/react), use the same short-lived viewer model.

[Source](https://github.com/NexusFox88/FlashBoard/tree/main/packages/client) · [Documentation](https://flashboard.mintlify.app/) · [Report a problem](https://github.com/NexusFox88/FlashBoard/issues) · MIT
