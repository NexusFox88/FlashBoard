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

## Add a dashboard to an existing Next.js project

Run in the package that owns `app/` or `src/app/`. Use TypeScript, Node 22.13+ (24 recommended), npm, React 18.3 or 19 and PostgreSQL. Your normal Next.js server runs the queries.

```sh
npx --yes @flash_board/sdk@0.7.0 add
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
npx --yes @flash_board/sdk@0.7.0 plan --diff --json
npx --yes @flash_board/sdk@0.7.0 add --expect "$DIGEST" --json
npx --yes @flash_board/sdk@0.7.0 status --json
npx --yes @flash_board/sdk@0.7.0 undo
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
npm install @flash_board/sdk@0.7.0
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

## Installer privacy

On first interactive use, **Enter enables usage reporting**, **n** remembers a refusal and **s** skips once. The CLI, SDK installer and local MCP tools share your OS account’s choice. No first-run prompt or enrollment in JSON mode, pipelines or MCP. Set `DO_NOT_TRACK=1` before starting to suppress reporting. Run `flashboard-sdk telemetry preview` offline or `flashboard-sdk telemetry disable` to delete the ID and keep reporting off.

Cloudflare relays a random installation ID, tool, operation, outcome, version, OS and CPU family to PostHog US. No arguments, SQL, paths, prompts, row data or credentials are included. The server SDK, React components and generated reports send no usage events. [Fields and privacy controls](https://github.com/NexusFox88/FlashBoard/blob/main/docs/reference/CLI.md#optional-usage-reporting).
