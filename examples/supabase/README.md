# Team revenue with Supabase, Recharts and shadcn/ui

Add a customer revenue card to a Next.js application. Sign in through Supabase, get the user's current team through a row-level security policy and display a FlashBoard chart in your own layout. Change markets or switch to a table without another read.

[Try the interactive chart](https://nexusfox88.github.io/FlashBoard/sales-demo/) · [Supabase integration guide](https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/) · [Chart recipe](https://nexusfox88.github.io/FlashBoard/recharts-embedded-dashboard/) · [UI starter](https://nexusfox88.github.io/FlashBoard/shadcn-dashboard-template/)

## Run the integration

Use Node 22.20+ and Docker Compose v2. The first run downloads the official Supabase Postgres, GoTrue and PostgREST images and the public FlashBoard 0.4.3 native image. No hosted accounts or environment files are needed. Start from a clean checkout.

```sh
git clone --depth 1 https://github.com/NexusFox88/FlashBoard.git
cd FlashBoard/examples/supabase
npm ci
npx playwright install chromium
npm test
npm start
```

Open the printed loopback address. Sign in as Ada with password `sample-only`. Select US, switch to Table, then sign out and try Ben or Cam. These local accounts use synthetic data. The fixture creates preconfirmed accounts without SMTP. Each command uses a new Compose project and random ports. Stop with Ctrl+C. If interrupted during cleanup, run `node run.mjs --cleanup PROJECT` with the printed project ID. Restart after an hour when the example issuer expires.

| Login         | All markets |     US | After sign-out                  |
| ------------- | ----------: | -----: | ------------------------------- |
| Ada · Acme    |      $4,000 | $2,600 | Replayed app cookie returns 401 |
| Ben · Beta    |      $9,000 | $5,200 | Replayed app cookie returns 401 |
| Cam · no team |         403 |    403 | Replayed app cookie returns 401 |

The browser test removes Ada's membership while she is signed in. Refresh must clear the card and return 403. The test checks each team's results against SQL and the public sample, rejects tenant overrides and checks chart/table switches at desktop and mobile widths.

## Adapt this starter

1. [orders.sql](orders.sql) gives an authenticated user access to their own membership and orders through Supabase RLS. [run.mjs](run.mjs) verifies both users and an unassigned user against the real Data API. Use a dedicated local database only.
2. [provision.mjs](provision.mjs) registers the orders table and a saved monthly chart. The reporting role can read both teams' orders, even though it cannot read memberships. It does not inherit a Supabase user. Keep the separate reporting connection private.
3. [The Next.js handler](app/api/revenue/route.js) verifies the login with Supabase, reads the active membership under RLS and issues a server-side viewer scoped to that tenant. It checks membership again before responding and revokes the viewer in a finally block. The browser receives the tenant name and twelve monthly market totals. Market selection is local display state.
4. [Report](components/report.jsx) is the reusable client component. Copy it with [the UI components](components/ui), [class helper](components/utils.ts) and [styles](app/style.css). Supply one team's aggregated rows. A public sample is never a data access policy.

For a hosted project, replace the local sign-in form, fixed account list and process-local login map with your existing server-side session, expiry, renewal and logout handling. [supabase.mjs](supabase.mjs) supports a hosted URL and publishable key when the fixture ports are absent. Keep issuer credentials on the server. Verify the reporting role grants, configure HTTPS and arrange for the host to clear displayed values when access changes. The example rechecks on reads and has no remote push notification. The synthetic login service is for loopback only.

## Deploy a credential-free UI preview

[Deploy the preview to Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FNexusFox88%2FFlashBoard%2Ftree%2Fmain%2Fexamples%2Fsupabase) or import the repository with root directory `examples/supabase`, framework Vite, command `npm run preview:build`, output `dist`. The static preview shares the report component and bundles both synthetic teams from [sample.json](sample.json). It has no login, API routes or live database. Never replace this public file with customer data.

## Component provenance

The Card, Chart and Table source comes from the shadcn/ui new-york-v4 registry, with local imports, formatting and tooltip spacing adapted. See [MIT notice](components/ui/LICENSE), [Chart](https://ui.shadcn.com/r/styles/new-york-v4/chart.json), [Card](https://ui.shadcn.com/r/styles/new-york-v4/card.json) and [Table](https://ui.shadcn.com/r/styles/new-york-v4/table.json). The remaining example code follows the repository MIT license.
