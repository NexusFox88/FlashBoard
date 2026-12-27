# Next.js embedded analytics with PostgreSQL, ECharts and Recharts

Run a customer reporting page with two presentations of one revenue metric. The iframe contains a saved dashboard. The custom React view loads one grouped result for ECharts, Recharts and a table. Both use the same five orders. Switch accounts and replay the old grants.

[Next.js implementation](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/) · [Headless embedded analytics](https://nexusfox88.github.io/FlashBoard/headless-embedded-analytics/) · [Download this folder](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz)

## Run locally

Extract the download in a new folder. Use Node.js 22.20+ and Docker with Compose v2. Allow npm and Docker to fetch dependencies. No database account or AI key is needed.

```sh
npm ci
npx playwright install chromium
npm test
npm start
```

Open the printed loopback address. Choose **Ada · Acme**. The iframe and the native view should both show 4,000. Choose **View as table** to see GB 1,400 and US 2,600. Select **US** to see 2,600 while the iframe stays at 4,000. Choose **Ben · Beta** to see 9,000. Sign out to clear both views. Each run creates a new database and service. Ctrl+C stops the app and removes its Compose resources. If the process is killed, use the project name printed at startup with `node run.mjs --cleanup PROJECT` in this folder. Never point these fixture scripts at customer data.

## Use the React component on its own

In a React app configured for shadcn, run this command.

```sh
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/result-switch.json
```

Alternatively copy [result-switch.tsx](app/result-switch.tsx) and [result-view.tsx](app/result-view.tsx) together and install `echarts@6.0.0`. Pass unique category names and finite numbers or `null` for missing observations. It renders an SVG chart, observes the container size and disposes the chart when you switch to the HTML table. The component has no FlashBoard dependency.

```jsx
import { ResultSwitch } from "@/components/result-switch";

export function Orders() {
  return (
    <ResultSwitch
      label="Orders by country"
      dimension="Country"
      metric="Orders"
      rows={[
        { name: "GB", value: 14 },
        { name: "US", value: 26 },
      ]}
    />
  );
}
```

To measure the headless view alone, append `?view=headless` to the printed app URL. The test uses the fixture's own pg_stat_statements extension to count the reporter's revenue aggregates. Expect one for initial load, zero for three chart/table round trips, one for the US filter, and one for the account change. The default page also loads an iframe, which makes separate queries.

## Follow the request

1. [The fixture](orders.sql) gives a read-only PostgreSQL login access to one table. The [runner](run.mjs) checks all four country totals with SQL. It starts the public FlashBoard native image by digest and builds the Next.js app locally.
2. [Provisioning](provision.mjs) registers the dataset, defines revenue as SUM(amount) in whole dollars, and saves a dashboard. A temporary author restricted to one connection creates the dashboard, gets 403 when trying to issue a viewer session and is revoked before Next.js starts. Only the host gets a one-hour issuer restricted to this connection and embed operations. The browser receives short-lived viewer grants.
3. [The Route Handler](app/api/viewer/route.js) maps a synthetic login cookie to membership. It rejects caller-supplied tenants. The session carries a mandatory tenant filter. The iframe origin is the service. The headless query originates at the app.
4. [The page](app/page.jsx) keeps the result above the renderer switch. Table and chart share rows. Account changes clear the old result and revoke both grants. Issuing different permissions on the same access key can retire the first grant, so the host keeps separate keys under each login.
5. [The browser test](verify.mjs) checks both widths against [the expected results](expected.json). One browser POST to `/analytics/query` loads revenue, switching renderers adds none, and changing the filter or account adds one each. The iframe uses separate requests. The test scans host documents, scripts and API traffic for the seven literal server secrets. This does not cover encoded values or logs. A hidden metric and replays of both revoked grants return 403. Issuing a new grant while signed out returns 401.

## Adapt to a production host

The account buttons are a loopback-only test fixture. Replace them and the in-memory map with verified host authentication, shared session storage and a fresh membership lookup. Keep issuer credentials server-side. Use HTTPS and secure cookies. Renew before expiry and revoke both keys on logout or membership changes. Limit customer-specific dimensions, metrics and filters in the grant. This example enforces row-level security through FlashBoard query policies. It does not configure PostgreSQL RLS or measure database query cost.

## One database query, three renderers

Open the printed URL with `?view=headless`. Choose Ada. Change ECharts to Recharts and open the accessible table. All three use GB $1,400 and US $2,600 from one response. The grouped query counter tracks successful requests in this view. The separate iframe has its own queries. Run `npm test` to measure actual aggregates with PostgreSQL's pg_stat_statements. Changing the market to US or switching to Ben runs a new query. A truncated or malformed response must never become a total.

## Try the HTTP API without a browser

After `npm ci`, run `node run.mjs --http` with Docker Compose, Python 3, bash, curl and jq available. This creates an isolated service and the same five orders. Each [Node](http/client.mjs), [Python](http/client.py) and [curl](http/client.sh) example issues a short viewer grant, checks the metric catalog, queries revenue by country, revokes its session and checks that the next read returns 403. The launcher supplies temporary credentials to server processes and removes its sample on exit. Never use the hard-coded sample tenant as a substitute for application membership.
