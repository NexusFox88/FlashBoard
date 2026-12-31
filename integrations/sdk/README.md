# FlashBoard for Node.js

[简体中文](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.zh-CN.md) · [Metric definitions](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/example.mjs) · [SQLite example](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/demo.mjs)

Add a report to an existing app without deploying a BI server. Your server checks membership, runs parameterized queries on its own connection and sends the chart results to React. The SDK opens no pool, runs no background service and needs no FlashBoard credentials.

## Start with the query you already have

If your app can return a small, authorized list of orders, keep that query and the functions that calculate your numbers. The SDK checks the scope of every row, applies the selected filters and passes matching rows to each metric. A single read supplies all the charts. Try the [runnable example](https://github.com/NexusFox88/FlashBoard/tree/main/examples/business-queries).

```js
import { createQueryDashboard } from "@flash_board/sdk";
import { membership, listOrders, revenue } from "./orders.js";

export const report = createQueryDashboard(
  {
    scope: ["team"],
    key: ["id"],
    dimensions: [{ field: "region", type: "string", filterable: true }],
    metrics: { revenue }, // revenue(rows) returns a number, a decimal string or null
    charts: [
      { id: "total", type: "metric", title: "Sales", metric: "revenue" },
      {
        id: "markets",
        type: "bar",
        title: "By region",
        metric: "revenue",
        dimension: "region",
        details: ["id", "amount"],
      },
    ],
  },
  {
    authorize: membership, // viewer -> { team: verifiedTeamId } or null
    load: ({ scope, limit, signal }) => listOrders(scope.team, limit, signal),
  },
);
```

Return `report.handle(request, verifiedViewer)` from your own POST route. For server-only use, call `report.run(verifiedViewer, { chartId: "markets" })`. Render a single chart with `<Dashboard endpoint="/api/report" viewerKey={viewerKey} chartId="markets" />`. Remove `chartId` for the whole report. Select a bar to narrow the results, then choose **View records**. A chart ID controls presentation only. Every chart on one endpoint must have the same audience. Set `viewerKey` to a non-secret value that changes with the viewer and workspace.

- For Next.js `add`, export `model` (the first argument), `authorize` and `load` in `lib/flashboard.ts`. Read membership from the current server session. Do not also export `execute`. For a manual TypeScript binding, specify `createQueryDashboard<Viewer, Order>`.
- `load({ scope, filters, signal, limit }, viewer)` returns flat facts already restricted by all scope keys. Bind the supplied limit (5,001). Larger results fail with `TOO_MANY_ROWS` instead of showing partial totals. Push validated filters down when useful. The SDK checks them again. Use database aggregation for large data. The host must enforce read-only access and driver timeouts.
- Use stable string or safe integer key fields. Exact repeated flat rows count once. Conflicting values at one key fail with `CONFLICTING_FACT`. Project driver objects to scalars and dates to ISO calendar days. Dimensions support string, number, boolean and date. Enable `filterable` for equality, plus `gte` and `lt` on numbers and dates. Example request: `{"filters":[{"field":"region","op":"eq","value":"East"}]}`.
- Metrics are synchronous pure functions of a read-only slice. Compute ratios from eligible totals. Honor the distinction between unknown and zero. A grouped chart calls each metric per group. Details show the filtered source rows, including rows excluded by a metric formula. Only list safe columns. Send `{"drill":{"chartId":"markets","index":0},"filters":[{"field":"region","op":"eq","value":"East"}]}` to read up to 50 records sorted by key. Each page repeats authorization and reflects live data. Never grant access using a filter.

When access is denied, the React view clears results, selections and open records. After access is restored, choose **Refresh** to return to the report with the original host filters.

## Add a dashboard to an existing Next.js project

Run in the package that owns `app/` or `src/app/`. Use TypeScript, Node 22.13+ (24 recommended), npm, React 18.3 or 19 and PostgreSQL. Your normal Next.js server runs the queries.

```sh
npx --yes @flash_board/sdk@0.4.1 add
```

Start your app as usual. Sign in and open the URL printed by the command. For `[slug]` use a workspace you administer. No migrations or extra credentials.

| Recognized project shape                                                                                                           | Page                          | What determines access                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [Next.js SaaS Starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361) with Drizzle          | `/dashboard/analytics`        | `getUser` and `getTeamForUser` must agree. Activity is limited to this user and team.                                              |
| [Prisma starter](https://github.com/reedsullivaan/nextjs-saas-starter/tree/3f64f71bb51eeb0f707676af4a2ea46c1b2052ca) with NextAuth | `/dashboard/[slug]/analytics` | The session user must be an owner or admin of the requested workspace. The server looks up the ID before counting members by role. |
| Drizzle ticket app with `requireOrgAccess` and `tickets.source_platform`                                                           | `/dashboard/service-report`   | Organization owners and admins see their own channel totals.                                                                       |

These are structural matches. Review the generated policy against your app’s rules. An ORM alone cannot establish access. The command scans named TypeScript exports and schema files without importing your modules. It creates `flashboard/`, a page and `POST /api/flashboard`. npm installs the pinned SDK under `flashboard/node_modules` with lifecycle scripts disabled. Your root manifest and lockfile stay intact. Commit the generated source. On a clean checkout, run `add` again before building to restore the ignored dependencies. If you customize generated files, install using `npm install --prefix flashboard --workspaces=false --ignore-scripts --omit=peer --no-bin-links --package-lock=false` and manage changes in Git.

### Review and undo

```sh
npx --yes @flash_board/sdk@0.4.1 plan --diff --json
npx --yes @flash_board/sdk@0.4.1 add --expect "$DIGEST" --json
npx --yes @flash_board/sdk@0.4.1 status --json
npx --yes @flash_board/sdk@0.4.1 undo
```

For automation, set `DIGEST` to the reviewed plan’s `digest`. A changed input invalidates it. A repeat install leaves an intact installation alone. Undo checks generated files and the installed dependency tree before removing them. Edited files and conflicting routes stop the operation. Undo does not touch your database.

### Bind a different login

If the command reports `BINDING_REQUIRED`, use your server’s actual access check. For `src/app` place the binding under `src/lib`. Replace the two local imports below and match the scope key to your model. A missing or revoked grant must return null.

```ts
// lib/flashboard.ts
import { currentReportingMembership } from "./access";
export { model } from "./support-model";

export async function authorize() {
  const member = await currentReportingMembership();
  return member?.canViewSupport ? { workspace: member.workspaceId } : null;
}
```

Export one Drizzle PostgreSQL client (`db` or `getDb`) or Prisma client (`db` or `prisma`) in `lib/db.ts`, `lib/db/drizzle.ts`, `lib/db/index.ts`, `lib/prisma.ts`, `server/db.ts` or `db/index.ts`. For other clients or multiple connections also export `execute` from the binding using the driver contract below. The binding page is `/analytics`. Check both allowed and denied users before exposing the route. Configure your database statement timeout, especially for drivers without query cancellation.

## Try a report in memory

In an empty directory with Node 24, run the packaged example. It uses Node's SQLite module and synthetic data. React is optional.

```sh
npm init -y
npm install @flash_board/sdk@0.4.1
node node_modules/@flash_board/sdk/demo.mjs
```

Expect **11 requests, 30% automated**. Discord resolved 1 of 8 assessed requests. Slack resolved 2 of 2. A widget request has no assessment. The metric divides 3 by 10, leaving the unassessed request out of the denominator. Selecting Slack gives 2 requests and 100%. Removing the membership gives `403 ACCESS_DENIED`. Another workspace's 900 requests never enter either total.

## Use your PostgreSQL pool

The included server model reads `public.support_daily` at one row per workspace, day and channel. Map an existing view to these columns or copy the model and change the fields. For this example use a text workspace ID and an ISO calendar day such as `2026-12-02`. Check the source key for duplicates. Use a read-only role or transaction and set a database statement timeout.

```sql
CREATE TABLE public.support_daily (
  workspace text, day date, channel text,
  received integer NOT NULL, assessed integer NOT NULL, automated integer NOT NULL,
  PRIMARY KEY (workspace, day, channel)
);
INSERT INTO public.support_daily VALUES
  ('one', '2026-12-01', 'Discord', 8, 8, 1),
  ('one', '2026-12-02', 'Slack', 2, 2, 2),
  ('one', '2026-12-03', 'Widget', 1, 0, 0),
  ('two', '2026-12-01', 'Private', 900, 900, 900);
```

Use that fixture only in a disposable database. In a Next.js App Router project, put this server handler in `app/api/support/route.ts`. Replace the two local imports with your existing node-postgres pool and access check. The check must resolve the signed-in user and verify their current workspace and permission to read reports on every request.

```ts
import { createDashboard } from "@flash_board/sdk";
import { model } from "@flash_board/sdk/example";
import { pool } from "@/db";
import { getReportMembership } from "@/auth";

const report = createDashboard<Request>(model, {
  async authorize(request) {
    const member = await getReportMembership(request);
    return member?.canReadReports ? { workspace: member.workspaceId } : null;
  },
  async execute({ text, values, signal }) {
    signal.throwIfAborted();
    const { rows } = await pool.query(text, values);
    return rows;
  },
});

export function POST(request: Request) {
  return report.handle(request, request);
}
```

The first argument to `handle` supplies the HTTP request. The second is your host context. The example passes the same request to the access check. With Drizzle over postgres.js, keep the application's existing `db.$client` and pass SQL and values separately. No connection string belongs in a browser or in the model.

## Mount the dashboard

The SDK includes the chart renderer for React 18.3 and 19. Import the styles once. Render the following component in the signed-in page.

```tsx
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";

export function Support({ viewerKey }: { viewerKey: string }) {
  return (
    <Dashboard
      endpoint="/api/support"
      viewerKey={viewerKey}
      title="Support activity"
    />
  );
}
```

Change `viewerKey` when the account, workspace or permission revision changes. It only resets UI state. It is never sent as authorization. Unmount on logout. Select a bar with the mouse or Enter, remove its filter, and choose **Show table** to inspect results without another query. Send `filters` as a prop to add host controls. The component rechecks access on refresh and when the tab becomes visible. It polls every 60 seconds by default. Set `refreshMs={0}` to disable polling. A rejected request clears the report. The SDK cannot recall data already delivered to a browser.

## Define and verify your own metrics

Keep the definition in a server module. `scope` lists required source columns. Every query includes all of their current authorized values, combined with AND. A missing scope, a failed lookup or a null membership denies access. For example, use `["workspace", "team"]` only when both are present in the source and returned by `authorize`. Use your application view or database row policies for more complex rules.

- Start with `const definition = { ...model, charts: model.charts.slice(0, 3) }` or define a `DashboardModel` with your source, grain, dimensions, metrics and charts. An aggregate can sum a field. A ratio references two metrics by ID. A zero denominator yields null. Physical key uniqueness is the host's responsibility.
- `createDashboard` validates the definition before serving requests. Choose up to 20 metric, line, bar or table panels. Each has one metric. Group non-metric panels by one dimension. A panel returns at most 200 rows by default, with a configurable maximum of 1,000. Look for `data.truncated`.
- `report.run(context, input, signal)` returns `{ charts }` or throws `ReportError`. `report.handle(request, context)` accepts a JSON POST up to 16 KiB. Send `{}` or `{"filters":[{"field":"channel","op":"eq","value":"Slack"}]}`. Only dimensions marked `filterable: true` accept filters. Send up to 16. Use `eq` or, for numeric and temporal fields, `gte` and `lt`. Normalize driver dates to ISO days and numeric dimension values to numbers.
- Pass all generated bindings unchanged. The host owns authentication, CSRF defenses, quotas, transaction consistency and cancellation. Statements run sequentially with a shared 5-second budget (`timeoutMs` up to 60,000). The SDK stops waiting and scheduling work on cancellation. To interrupt an active query, connect `signal` to a driver that supports cancellation or enforce a database deadline. The example checks cancellation before dispatch.
- Test two workspaces, a revoked viewer, a forged scope filter and an independent SQL total. PostgreSQL and SQLite have end-to-end fixtures. Other dialects require host-specific driver bindings and validation.

For saved dashboards, iframe access or managed publication workflows, use the [FlashBoard service](https://flashboard.mintlify.app/first-dashboard).

### Grouping and pagination

Three totals and a breakdown can run in two SQL statements. Panels share a query when their dimension and row limit match and the combined metric dependencies fit the query limits. A panel only receives its own columns.

For a grouped chart with `data.truncated`, repeat the same filters and send `{"page":{"chartId":"source","index":1}}` to request the second page. The response contains just that panel. Pages start at zero, sort by dimension and stop at an offset of 100,000. Check `page.canAdvance`. Each request rechecks membership. Pages are live reads, so changes can shift rows. Narrow the filters for a stable slice. For long category lists, search and table view work on the loaded page without querying the database.
