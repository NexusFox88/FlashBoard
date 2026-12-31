# FlashBoard for Node.js

[简体中文](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.zh-CN.md) · [Metric definitions](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/example.mjs) · [SQLite example](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/demo.mjs)

Add a report to an existing app without deploying a BI server. Your server checks membership, runs parameterized queries on its own connection and sends the chart results to React. The SDK opens no pool, runs no background service and needs no FlashBoard credentials.

## Try a report in memory

In an empty directory with Node 24, run the packaged example. It uses Node's SQLite module and synthetic data. React is optional.

```sh
npm init -y
npm install @flash_board/sdk@0.1.0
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

In a React 19 app, install `npm install @flash_board/react@0.8.1` alongside the SDK. Import the styles once. Render the following component in the signed-in page.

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
