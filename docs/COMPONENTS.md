# Add analytics to React with your own data

If your app already returns the right rows for the signed-in customer, start there. The [component catalog](https://nexusfox88.github.io/FlashBoard/components/) has 19 React components. Each page includes a working example, data shape, dependencies and source. You can use them without a FlashBoard server, model key or agent.

**Installer privacy.** The first interactive command explains [usage reporting](reference/CLI.md#optional-usage-reporting). Press Enter to share, n to decline or s to skip. Set `DO_NOT_TRACK=1` to suppress it. The server SDK and React components do not report viewer activity.

## Reuse an existing business query

Start with [a working order report](https://github.com/NexusFox88/FlashBoard/tree/main/examples/business-queries). It uses Node 24 and in-memory SQLite. Run `npm install --ignore-scripts --workspaces=false` and `npm test` in that example directory. A repeated order counts once. The order with an unknown cost contributes to revenue but stays out of both sides of the margin calculation. Eligible profit is 1,400 cents on 10,000 cents of eligible revenue.

In your server module, keep your existing membership lookup, data access and metric functions. Return a flat row per order with `id`, `team`, `region` and `amount`. Load rows for the authorized team only and pass the supplied limit to the database.

```js
import { createQueryDashboard } from "@flash_board/sdk";
import { membership, listOrders, revenue } from "./orders.js";

export const report = createQueryDashboard(
  {
    scope: ["team"],
    key: ["id"],
    dimensions: [{ field: "region", type: "string", filterable: true }],
    metrics: { revenue },
    charts: [
      { id: "sales", title: "Sales", type: "metric", metric: "revenue" },
      {
        id: "markets",
        title: "Markets",
        type: "bar",
        dimension: "region",
        metric: "revenue",
        details: ["id", "amount"],
      },
    ],
  },
  {
    authorize: membership,
    load: ({ scope, limit, signal }) => listOrders(scope.team, limit, signal),
  },
);
```

Return `report.handle(request, verifiedViewer)` from a same-origin POST route. Membership must resolve to `{ team }` or null for the verified viewer on every request. In a Next.js project with custom bindings, export the definition as `model` along with `authorize` and `load` in `lib/flashboard.ts` before running `add`.

```tsx
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";

<Dashboard endpoint="/api/orders" viewerKey={viewerKey} chartId="markets" />;
```

Remove `chartId` to show all panels from one read. Select a bar, choose **View records** and verify that only matching IDs and amounts appear. Remove the viewer’s membership, then refresh. The endpoint should return 403 and clear the chart, selected labels and open records. After restoring membership, refresh to go back to the report with only the filters supplied by the host. Change the non-secret viewer key whenever identity or workspace changes.

- A chart ID controls presentation. Give the whole endpoint one audience. Only include `details` if every permitted viewer can read those fields for all matching rows. Each page rechecks access and reads up to 50 records in key order. A metric may exclude some of these records from its calculation.
- Pass the supplied limit of 5,001 to detect overflow. More than 5,000 rows produces `TOO_MANY_ROWS`. For larger datasets use the database aggregation path below. Keep a driver timeout in both paths.

## Find queries in an existing app

Run `npx --yes @flash_board/sdk@0.7.0 inspect --json` at the package root. The CLI parses JS and TypeScript with Babel. It lists candidate exports with their files, lines, parameters, declared type hints and database operations. A route that calls Prisma's `findMany` can appear alongside a Drizzle query. It never imports your project or prints function bodies or default values.

Review `queries` and `authentication` locally. A name match does not establish authorization or prove a query is complete. Check for hidden pagination, joins and tenant predicates. Review `skipped` and `truncated` before concluding a query is absent. The scan skips symlinks and generated directories and stops at 1,500 source files, 16 MiB or 12,000 directory entries. For custom bindings, connect the reviewed functions in `lib/flashboard.ts` (under `src` for `src/app`), then use `plan --diff --json`.

### Connect one reviewed query

A workspace admin needs membership counts by role. If the app already exports this read, the CLI can call it directly.

```ts
// lib/reports.ts
import { db } from "./db";

export function listMembers(workspaceId: string, limit: number) {
  return db.member.findMany({
    where: { workspaceId },
    take: limit,
    select: { id: true, workspaceId: true, role: true },
  });
}
```

Look for `lib/reports.ts#listMembers` in `bindings`. In a recognized Next.js workspace starter, the generated route looks up the signed-in user's owner or admin membership for the requested slug. It passes only that workspace ID and a row limit to the query. Check the generated guard, category and identity before writing anything.

```sh
npx --yes @flash_board/sdk@0.7.0 plan --query auto --diff --json
# DIGEST = the reviewed plan's digest
npx --yes @flash_board/sdk@0.7.0 add --query auto --expect "$DIGEST" --json
npx --yes @flash_board/sdk@0.7.0 status --json
npx --yes @flash_board/sdk@0.7.0 undo
```

Use `--query lib/reports.ts#listMembers` on both commands for an explicit choice. Automatic selection stops on a partial scan or several matches. A changed source invalidates the reviewed digest. Re-run the plan. The selected reference is saved in `flashboard/query.json`. Plain `add` keeps its original starter behavior.

Eligible reads have a named TypeScript export, typed scope IDs and a numeric `limit`, positional or destructured with an inline type. Use a direct Prisma `findMany` with `where`, `select` and `take`, or a Drizzle `select().from().where().limit()` with direct equality checks. Return `id`, every scope field and one categorical field such as `role` or `status`. The report counts distinct records and categories and groups the records. At 5,001 rows it refuses a partial count. Use a custom binding for joins, sums, pagination or other shapes. Where no starter matches, a same-module `authorize()` must return exactly those scope keys or `null`. Review the real login logic. Static analysis cannot verify its behavior.

### Switch users without keeping the previous report

Build the UI key with `analyticsViewerKey({ userId, workspaceId, permissionVersion })` from `@flash_board/sdk/react` or `/headless`. Pass an empty key during transitions. For local data, `useLocalAnalytics(rows, viewerKey, rowsViewerKey)` hides rows until their original key matches. After login, logout or permission changes, call `notifyViewerChange()` to invalidate mounted remote views and signal other tabs on the same origin where BroadcastChannel is supported. It sends no credentials.

Generated routes set `recheckAccess: true`. In custom reports enable it on the host and re-read current permissions in `authorize`. A changed scope or optional `viewerId`, or a revoked grant, discards the in-flight result with HTTP 403. Both checks share the query deadline. Avoid request-cached access decisions. A UI key cannot revoke a response already delivered.

## Keep your own React charts

Use the headless entry for an existing Recharts or ECharts view. It has no dependency on either renderer. This example assumes the `markets` bar chart above.

```tsx
import { useAnalytics } from "@flash_board/sdk/headless";

export function Markets({ viewerKey }: { viewerKey: string }) {
  const view = useAnalytics({
    endpoint: "/api/report",
    viewerKey,
    chartId: "markets",
  });
  if (view.error) return <button onClick={view.refresh}>Retry</button>;
  if (view.loading) return <p>Loading…</p>;
  return (
    <>
      <button onClick={() => view.clear()}>All regions</button>
      {view.rows.map((row) => (
        <button
          key={String(row.region)}
          onClick={() => view.select("region", String(row.region))}
        >
          {String(row.region)} · {String(row.revenue)}
        </button>
      ))}
    </>
  );
}
```

`rows` is the first panel's data. Use `charts` for other panels. Connect a Recharts bar's `onClick` to `view.select("region", entry.payload.region)` or an ECharts category click to `view.select("region", event.name)`. Use `view.records("markets")` for allowed details, `move(id, index)` for pages and `back()` to keep the current filter. Change `viewerKey` on session or workspace changes. Local-only `useLocalAnalytics(rows, viewerKey)` filters already authorized rows in memory and makes no requests. Never send it private rows to hide in the browser.

## Explain a metric

Opt in per metric card. In a business query model, use `eligible: { margin: row => row.cost != null }` and configure the card below. Define `profit`, `revenue` and `margin` as pure functions on the supplied rows. Return `null` for a ratio with no denominator.

```js
{
  id: "margin", type: "metric", title: "Gross margin", metric: "margin",
  explain: { formula: "Profit ÷ priced revenue", numerator: "profit", denominator: "revenue" },
  details: ["id", "amount", "cost"]
}
```

The card and its records use the same eligibility rule. The SDK checks the reported ratio against the operands and returns `409 METRIC_MISMATCH` on disagreement. It does not validate the business definition. For a semantic SQL ratio use only `explain: { formula: "Automated ÷ reviewed" }`. The operands come from the semantic model, with no extra round trip. `chart.explanation` exposes only the authored labels, selected filters, calculation time, opted-in operands and, for business queries, included, excluded and duplicate counts. These fields are public to everyone allowed on the endpoint. Keep SQL, source paths, hidden policy values and private breakdowns out of these labels. The timestamp is calculation time, not source freshness.

## Run queries in your backend

[Try the SDK sandbox](https://nexusfox88.github.io/FlashBoard/sdk-sandbox/) to see two totals and a breakdown run in two queries. Compatible panels share a statement when their dimension and limit match. The SDK projects each result back to the panel’s own columns.

The React dashboard searches the current page locally. For a custom viewer send the original filters with `{"page":{"chartId":"breakdown","index":1}}` to load the second page. The response contains one grouped panel. Use `page.canAdvance` to continue. On an access error clear the entire report. [Compare two routes with the same PostgreSQL login checks](https://nexusfox88.github.io/FlashBoard/flashboard-vs-drizzle-cube/).

For a Next.js App Router project with PostgreSQL, run this from the application package with Node 24 and npm.

```sh
npx --yes @flash_board/sdk@0.7.0 add
```

Sign in and open the printed URL. On the Drizzle SaaS Starter, `/dashboard/analytics` shows only your own team activity. On the Prisma starter, `/dashboard/[slug]/analytics` counts members by role after an owner or admin check. A URL never proves membership.

Run `npx --yes @flash_board/sdk@0.7.0 plan --diff` to inspect the generated files without writing them. Use `status` to check an installation and `undo` to remove untouched files. Run `add` again before building on a fresh checkout. [See supported projects and custom access checks](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/sdk) · [中文接入指南](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.zh-CN.md).

When your app already verifies membership and owns a database connection, use the [in-process SDK](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/sdk). Run this example with Node 24 in an empty directory.

```sh
npm install @flash_board/sdk@0.7.0
node node_modules/@flash_board/sdk/demo.mjs
```

It computes 3 automated replies across 10 assessed requests. The eleventh has no assessment. Filtering to Slack changes 30% to 100%. Deleting the viewer’s membership denies the next query.

To use your own data, keep the [metric definitions](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/example.mjs) on the server. Bind the database and access functions in a route that handles JSON POST requests.

```ts
import { createDashboard } from "@flash_board/sdk";
import { model } from "@flash_board/sdk/example";
import { pool } from "@/db";
import { getReportMembership } from "@/auth";

const report = createDashboard<Request>(model, {
  async authorize(request) {
    const user = await getReportMembership(request);
    return user?.canReadReports ? { workspace: user.workspaceId } : null;
  },
  async execute({ text, values, signal }) {
    signal.throwIfAborted();
    return (await pool.query(text, values)).rows;
  },
});

export function POST(request: Request) {
  return report.handle(request, request);
}
```

Replace the two local imports with your app’s node-postgres pool and current membership check. Use a read-only transaction and a database timeout. Pass the generated bindings separately. The host must handle cancellation of active statements. The SDK stops waiting after five seconds by default.

The SDK includes a renderer for React 18.3 and 19. Use the same origin as your app.

```tsx
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";

export function Report({ viewerKey }: { viewerKey: string }) {
  return <Dashboard endpoint="/api/support" viewerKey={viewerKey} />;
}
```

Change `viewerKey` whenever the user, workspace or permissions change. This resets local state. Authorization comes from the server on every request. Select a bar, remove the filter and switch to the table. Check a second workspace and revoke access while the report is open. On refresh, the previous numbers must disappear.

For the source table, filters, error handling and limits, see the [English guide](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.md) or [中文接入指南](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.zh-CN.md).

## Use a public API or your own backend

Open the [playground](https://nexusfox88.github.io/FlashBoard/playground/#workbench) and select **JSON API**. To try a real feed, paste `https://api.npmjs.org/downloads/range/last-week/@flash_board/react`. Under **Map nested JSON**, set **Rows path** to `downloads`. Load the data, group by `day` and sum `downloads`. The chart should match the daily counts in that response. Package downloads include automated installs.

Preview one public page at a time. Your browser makes a credential-free GET. The endpoint must allow cross-origin requests and return JSON. Keep tokens and private URLs out of the input. For nested values, map fields such as `day=date, amount=stats.total`. For files or copied rows, choose CSV or JSON instead.

Choose **Live React** to export the mapping and chart. Install the renderer with `npm install @flash_board/react@0.8.1`, save the component as `Report.tsx` and render it in your application.

```tsx
import Report from "./Report";

export function Downloads({ scope }: { scope: string }) {
  return <Report endpoint="/api/downloads" scopeKey={scope} />;
}
```

Serve the mapped JSON shape from the same origin. Check authorization in the route before returning data. Change the scope key when the viewer, organization or permissions change. Only render the component while signed in. A scope key controls display state and grants no access. If you exported an active filter, pass the corresponding typed `filterValue`.

## Install just the AI usage dashboard

Create a sample in a new directory with Node.js 22+ and npm.

```sh
npm create @flash_board/relay@latest my-relay
```

Open [the local sample](http://127.0.0.1:4296/). Use [the standalone project](https://github.com/NexusFox88/relay-ai-usage-dashboard) for Docker setup. For existing apps use the [server-side tracker](https://www.npmjs.com/package/@flash_board/usage) to normalize finalized AI SDK, OpenAI, Anthropic or LiteLLM usage. Only record one final event per billable ID. Count retries against the same workspace and request ID, and never pass raw provider payloads to a browser.

[Run Relay](https://nexusfox88.github.io/FlashBoard/built-with-flashboard/) with AI SDK and PostgreSQL or [replay a synthetic delivery](https://nexusfox88.github.io/FlashBoard/relay/) without credentials. The server checks membership before returning any usage. Each successful model call gets a new ID. A repeated delivery keeps its original ID and rates. Revoke Sam’s access as Alex to test an open viewer session.

Use React 18.2 or 19 with CSS imports. Install the [npm package](https://www.npmjs.com/package/@flash_board/ai-usage) and commit your lockfile. The component does not require shadcn, a model API key or a FlashBoard server.

```sh
npm install @flash_board/ai-usage@0.1.1
```

```tsx
import { AIUsageDashboard } from "@flash_board/ai-usage";
import "@flash_board/ai-usage/styles.css";

const event = {
  id: "r1",
  day: "Mon",
  model: "Swift",
  input: 300000,
  output: 50000,
};

export function Usage() {
  return (
    <AIUsageDashboard
      requests={[event, event]}
      prices={{ Swift: { input: 2, output: 8 } }}
    />
  );
}
```

The two deliveries produce one request, 350,000 tokens and $1 in estimated spend. Rates are USD per million tokens. Provide rows in day order, using one model label per rate. Reserve `All` for the filter. The estimate excludes cache discounts and tool calls. Duplicate IDs with conflicting values trigger an error. Filter rows on your backend and use `key={scopeKey}` to reset the selected model when switching accounts.

## Run a signed-in PostgreSQL portal

The [SaaS starter](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/#postgres) starts a disposable PostgreSQL database and the released FlashBoard service. Use Node 24 and Docker Compose in an empty directory.

```sh
curl -fsSLO https://nexusfox88.github.io/FlashBoard/templates/tenant-starter/project.tar.gz
tar xzf project.tar.gz
npm ci && npm start
```

Set temporary passwords at the terminal. Sign in as Alex and compare Studio North ($4,000) with Paper Supply ($9,000). Open a private window as Sam. Sam can see only Studio North. Switch Alex back to Studio North and revoke Sam’s access. Verify the open report closes. Stop the app and run `npm test` to check the previous signed session against the service.

Read the [starter source and deployment boundaries](https://github.com/NexusFox88/FlashBoard/tree/main/examples/tenant-starter) before replacing the sample identities with your own application login.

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

## Install a dashboard in an existing app

With React 19, TypeScript and shadcn configured, pick **one** example below. Each command copies source files into your project. If you use a different components alias, adjust both imports. Review changes to shared files before accepting an overwrite.

### Show AI usage and estimated cost

```sh
npx shadcn@4.24.1 add NexusFox88/FlashBoard/ai-usage-dashboard
```

Save this as `Usage.tsx` and render `<Usage />` on a page. The two entries deliberately share a request ID.

```tsx
import { AIUsageDashboard } from "@/components/ai-usage-dashboard";
import "@/components/report.css";

export function Usage() {
  const event = {
    id: "r1",
    model: "Swift",
    day: "Mon",
    input: 300000,
    output: 50000,
  };
  return (
    <AIUsageDashboard
      requests={[event, event]}
      prices={{ Swift: { input: 2, output: 8 } }}
    />
  );
}
```

Expect **one request**, **350,000 tokens** and **$1** at these sample rates per million tokens. Replace the second event with `{ ...event, id: "r2" }` and the estimate doubles. If you change only its token count, the dashboard withholds the total until the conflicting events are resolved.

Use finalized events in day order. Keep provider keys on the server. For multiple tenants or providers, use IDs that are unique across the authorized result. [Reconcile a duplicate charge](https://nexusfox88.github.io/FlashBoard/learn/react-token-cost/).

### Show orders for the signed-in account

```sh
npx shadcn@4.24.1 add NexusFox88/FlashBoard/multi-tenant-dashboard
```

Save this as `Orders.tsx` and render `<Orders />`. The sample contains only rows the current viewer may see.

```tsx
import { MultiTenantDashboard } from "@/components/multi-tenant-dashboard";
import "@/components/report.css";

export function Orders() {
  const snapshot = {
    scopeKey: "ada-1",
    orders: [
      { id: "A1", market: "US", amount: 1600 },
      { id: "A3", market: "US", amount: 1000 },
    ],
  };
  return <MultiTenantDashboard scopeKey="ada-1" snapshot={snapshot} />;
}
```

Expect **$2,600**. Change only the component’s `scopeKey` to `"ben-2"`. The old rows disappear while the component waits for a matching snapshot. [Try a delayed response in the browser](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/).

When wiring the real API, capture the scope at request time. Rotate it on login, role or account changes, discard late responses, and clear both props on logout. This key protects the display. Authorize every read and export on the server. [Check the signed-in example](AGENT_EMBEDDING.md).

### If a component is missing

Run `npx shadcn@4.24.1 list NexusFox88/FlashBoard` to check the 19 components and two dashboards. If the import fails, compare your imports with the file paths printed by the CLI. If the layout has no styling, check where your framework allows global CSS and load `report.css` there once.

## Start with a working dashboard

Run a template in the browser or download the React project. Each one uses synthetic data. Open the project with Node 22.20+ and run `npm ci` followed by `npm run dev`.

| Template                                                                                  | Check a result                                                                                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [SaaS revenue](https://nexusfox88.github.io/FlashBoard/templates/saas-revenue/)           | Select Pro. A $6,240 annual subscription adds $520 to monthly revenue.                                     |
| [Product analytics](https://nexusfox88.github.io/FlashBoard/templates/product-analytics/) | Move the cutoff from January 19 to January 26. Pending retention becomes a measured zero.                  |
| [AI usage](https://nexusfox88.github.io/FlashBoard/templates/ai-usage/)                   | Eight deliveries represent seven billable requests. Verify the $19.86 total at the sample rates.           |
| [Customer portal](https://nexusfox88.github.io/FlashBoard/templates/customer-portal/)     | Filter Ada's orders to US for $2,600. Use the separate signed-in download for access and revocation tests. |

[Watch all four in 28 seconds](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Read the engineering blog](https://nexusfox88.github.io/FlashBoard/blog/) · [View source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Install from a named registry

The hosted registry contains the 19 individual components. Use the GitHub commands above for the two complete dashboards. To use short names in your project, merge this entry into the existing `registries` object in `components.json`. Keep the rest of the file.

```json
{
  "registries": {
    "@flashboard": "https://nexusfox88.github.io/FlashBoard/r/{name}.json"
  }
}
```

Run `npx shadcn@4.24.1 add @flashboard/funnel`. Inspect the generated funnel and panel files before accepting changes. The alias is local to your project.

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
