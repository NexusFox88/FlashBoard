# Add analytics to React with your own data

If your app already returns the right rows for the signed-in customer, start there. The [component catalog](https://nexusfox88.github.io/FlashBoard/components/) has 19 React components. Each page includes a working example, data shape, dependencies and source. You can use them without a FlashBoard server, model key or agent.

## Install a dashboard in an existing app

In a React project initialized with shadcn, choose one command. Both copy editable source and a shared stylesheet. Import `@/components/report.css` once, adjusting the path for your components alias.

```bash
npx shadcn@latest add NexusFox88/FlashBoard/ai-usage-dashboard
npx shadcn@latest add NexusFox88/FlashBoard/multi-tenant-dashboard
```

- [AI usage dashboard for React](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/#install) accepts finalized request events and separate input and output prices per million tokens. Send a repeated event to verify it counts once.
- [Multi-tenant dashboard for React](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#install) takes one server-authorized snapshot. Pause the sample response and change accounts to test stale data handling. Scope keys control display only. Enforce access on the server.

Run `npx shadcn@latest list NexusFox88/FlashBoard` to browse all 19 components and both dashboards.

## Start with a working dashboard

Run a template in the browser or download the React project. Each one uses synthetic data. Open the project with Node 22.20+ and run `npm ci` followed by `npm run dev`.

| Template                                                                                  | Check a result                                                                                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [SaaS revenue](https://nexusfox88.github.io/FlashBoard/templates/saas-revenue/)           | Select Pro. A $6,240 annual subscription adds $520 to monthly revenue.                                     |
| [Product analytics](https://nexusfox88.github.io/FlashBoard/templates/product-analytics/) | Move the cutoff from January 19 to January 26. Pending retention becomes a measured zero.                  |
| [AI usage](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/)                   | Eight deliveries represent seven billable requests. Verify the $19.86 total at the sample rates.           |
| [Customer portal](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/)     | Filter Ada's orders to US for $2,600. Use the separate signed-in download for access and revocation tests. |

[Watch all four in 28 seconds](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Read the calculation guides](https://nexusfox88.github.io/FlashBoard/guides.atom) · [View source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Install from a named registry

The full URL below works without a registry alias. To use short names in your project, merge this entry into the existing `registries` object in `components.json`. Keep the rest of the file.

```json
{
  "registries": {
    "@flashboard": "https://nexusfox88.github.io/FlashBoard/r/{name}.json"
  }
}
```

Run `npx shadcn@4.24.1 add @flashboard/funnel`. Inspect the generated funnel and panel files before accepting changes. The alias is local to your project.

## Put a revenue card in a page

From a React 19 TypeScript project configured for shadcn, run this command. Inspect the diff before accepting changes to shared files.

```bash
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/revenue-card.json
```

Prefer to copy the code? Open [Revenue](https://nexusfox88.github.io/FlashBoard/components/revenue-card/), copy both source tabs into your components directory and use your project's import alias. The card needs only React.

```tsx
import { RevenueCard } from "@/components/revenue-card";

export function OrdersHeader({ paidCents }: { paidCents: number | null }) {
  return (
    <RevenueCard
      value={paidCents === null ? null : paidCents / 100}
      period="January 2026"
    />
  );
}
```

Pass 400000 to see **$4,000**. Pass 0 for **$0** and null for **—**. While a request is pending, pass `loading`. For a failed query, pass an approved message in `error` and a retry handler in `onRetry`. Keep database error details off the page. Set the container's CSS `color-scheme` to match your theme.

## Pick the right input

| What you have                                 | Component                                                                                                                                                                                                                                              | What to pass                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| A single total or several independent metrics | [Revenue](https://nexusfox88.github.io/FlashBoard/components/revenue-card/), [Period change](https://nexusfox88.github.io/FlashBoard/components/comparison-card/), [KPI grid](https://nexusfox88.github.io/FlashBoard/components/kpi-grid/)            | Already scoped totals. A percentage of 4.2 means 4.2%. Use the same unit for both periods.                      |
| A grouped or time-ordered result              | [Chart and table](https://nexusfox88.github.io/FlashBoard/components/result-switch/), [Time series](https://nexusfox88.github.io/FlashBoard/components/time-series/), [Breakdown](https://nexusfox88.github.io/FlashBoard/components/breakdown/)       | One name and numeric value or null per point. Toggling the table reuses the rows.                               |
| A selection                                   | [Date range](https://nexusfox88.github.io/FlashBoard/components/date-range/), [Comparison](https://nexusfox88.github.io/FlashBoard/components/comparison-picker/), [Dimension](https://nexusfox88.github.io/FlashBoard/components/dimension-filter/)   | Host-controlled values and callbacks. Convert inclusive dates into query boundaries in your reporting timezone. |
| Additional context                            | [Drilldown](https://nexusfox88.github.io/FlashBoard/components/drilldown-drawer/), [Metric explanation](https://nexusfox88.github.io/FlashBoard/components/metric-explanation/), [CSV](https://nexusfox88.github.io/FlashBoard/components/csv-export/) | Only details and definitions the user can read. Leave restricted inputs unset.                                  |
| Task snapshots                                | [Task analytics](https://nexusfox88.github.io/FlashBoard/components/task-analytics/), [Customer activity](https://nexusfox88.github.io/FlashBoard/components/customer-activity/)                                                                       | One current snapshot per task. Deleted and future tasks are excluded. Backlog is an estimate for reopened work. |
| Subscription, order or request records        | [MRR](https://nexusfox88.github.io/FlashBoard/components/saas-overview/), [Sales](https://nexusfox88.github.io/FlashBoard/components/sales-analytics/), [Usage](https://nexusfox88.github.io/FlashBoard/components/usage-analytics/)                   | Use stable IDs. Resolve revisions first. For already aggregated sales use one summary with total and count.     |
| Timestamped events                            | [Funnel](https://nexusfox88.github.io/FlashBoard/components/funnel/), [Retention](https://nexusfox88.github.io/FlashBoard/components/cohort/)                                                                                                          | Supply the full observation window with ISO dates or timestamps with explicit UTC offsets.                      |

### Check the arithmetic

- Four visitors, two signups and one buyer give 50% at each step and 25% overall. Repeat payments count once. A payment before signup does not advance the user. An empty denominator has no percentage.
- Two people signed up in the week of January 5, 2026. One returned twice the next week. At January 19, 00:00 UTC the first group has 50% retention. The January 12 group is still pending. Weeks start on Monday.
- A $30 monthly plan plus a $120 annual plan contributes $40 of monthly recurring revenue. An inactive plan contributes nothing. Two deliveries of a 10-unit request plus a separate 5-unit request give 15 units.

## Connect a Viewer

Add the SDK when your app needs server-enforced customer scope. The [Next.js and PostgreSQL example](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/#run) supplies the login, `/api/viewer` endpoint and revenue view used below. Its sample identities are only for loopback development.

1. Install the four components and the client. For manual installation, keep the shared files beside the components.

```bash
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/revenue-card.json https://nexusfox88.github.io/FlashBoard/r/dimension-filter.json https://nexusfox88.github.io/FlashBoard/r/breakdown.json https://nexusfox88.github.io/FlashBoard/r/sales-analytics.json
npm install @flash_board/client@0.8.1
```

2. Save [viewer-report.tsx](https://nexusfox88.github.io/FlashBoard/r/viewer-report.tsx) beside the components. Have the backend check the login and current membership before issuing a [scoped session](embed/create-embed-session.md). Permit the revenue metric, country dimension and country filter on the same view. Keep the issuer credential on the backend.
3. In the signed-in client component, keep the returned session object stable until renewal. In the sample app, the response to the existing `send("custom")` call has this shape.

```tsx
import { ViewerReport } from "@/components/viewer-report";

type Session = {
  baseUrl: string;
  dashboardId: string;
  viewId: string;
  token: string;
};

export function Report({ session }: { session: Session | null }) {
  return session ? <ViewerReport session={session} /> : null;
}
```

The adapter sends two [analytics queries](QUERY_ANALYTICS.md) per selection, one scoped total and one country breakdown. The KPI and sales report share the total. The example grant excludes order counts, so the average is hidden. Check Ada at $4,000, select US for $2,600 and switch to Ben for $9,000. Changing sessions cancels pending reads and hides stale results. On logout, unmount the report and [revoke the session](embed/revoke-embed-session.md).

For CSV, enable `allowed` only when the application permits export. Supply an asynchronous `onExport` that calls the authorized [export endpoint](embed/export-permissions.md) and delivers its response. Never reconstruct denied exports from displayed rows.

## Update or remove

Review the [registry](https://nexusfox88.github.io/FlashBoard/r/registry.json) and the [SHA-256 manifest](https://nexusfox88.github.io/FlashBoard/r/checksums.json) before copying. The hashes describe the published source before CLI transformations. Record the files and hashes you use in your own repository. Keep the [MIT notice](https://nexusfox88.github.io/FlashBoard/r/LICENSE) when redistributing source. Dependencies retain their own licenses.

Reinstall without an overwrite flag and decline replacement of local edits. To uninstall, remove the import and component file. Check other imports before removing shared helpers or uninstalling a chart dependency.
