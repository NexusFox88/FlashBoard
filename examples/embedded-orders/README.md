# FlashBoard · One SQLite dashboard, two tenants and one React chart

Run the [multi-tenant iframe case](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/) and the [single React chart case](https://nexusfox88.github.io/FlashBoard/react-embedded-analytics/) from one local application. Five synthetic orders are mounted read-only. No FlashBoard source build or database account is needed.

## Start

Use Node.js 22.20+, npm, and Docker with Compose. From this directory (or the extracted [example archive](https://nexusfox88.github.io/FlashBoard/embedded-orders.tar.gz)) run:

```sh
npm ci
npm run setup
npm start
```

Setup runs the published 0.4.0 CLI demo with the pinned GHCR native image, selects available loopback ports and creates private configuration in `.demo/`. Do not share that directory. The sample host replaces the generated fixed-policy host. Open the printed URL. After a reload, use **Resume session** or sign in again if the login expired.

| Local user | Public sample password | Workspace |   All |    US | Order IDs after US filter |
| ---------- | ---------------------- | --------- | ----: | ----: | ------------------------- |
| alex       | sample-a               | Acme      | 4,000 | 2,600 | 1, 3                      |
| bea        | sample-b               | Beta      | 9,000 | 9,000 | 5                         |

1. Sign in as alex. Enter US in the iframe and download the Orders CSV. Verify the table above.
2. Select **React chart**. The same dashboard starts a fresh view. Check DevTools for a metadata read and one POST ending in `/countries/query`. Filtering to US issues another chart query.
3. Select **Restrict to summary** to revoke earlier grants for this login. The service denies order queries even with a direct API request. Switching back to the iframe shows 4,000 with no table or download.
4. Sign out. Sign in as bea in the same browser. Verify the 9,000 total and a single Beta order.

## Reproduce the checks

Stop the host with Ctrl+C first. Leave Docker running. The test starts its own host on the configured port and runs Chromium at 1440 and 390 pixels.

```sh
npx playwright install chromium
npm test
npm run stop
```

Read one JSON line per viewport. The arrays record POST paths relative to the dashboard API. The host session call, CORS preflights and the test’s direct authorization checks are separate. Browser request counts do not measure SQL statement counts.

| Field       | Expected evidence                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `dashboard` | One `/read` and four chart queries                                                                 |
| `mount`     | `/read`, then `/charts/countries/query`                                                            |
| `filter`    | Only `/charts/countries/query`                                                                     |
| `csvIds`    | `[1, 3]`                                                                                           |
| `orders`    | Full access 200, summary 403. Both earlier grants and the signed-out Beta grant return 401 or 403. |

The test keeps the original React viewer token in memory and retries the same detail request after restriction. A second grant from that login must also fail. The sample changes one login. For account-wide changes, revoke every affected login and refresh open views. Revocation cannot recall downloaded data.

On Linux, install browser system dependencies if needed with `npx playwright install --with-deps chromium`. Run setup again to restart the same data. To discard only this exercise's generated volumes after stopping the host, run `docker compose --project-directory .demo/service down -v`. Use a new directory for a fresh exercise.

## Trust boundary

[server.mjs](server.mjs) handles local sample sign-in, checks the requesting origin and creates a server-side session behind an HttpOnly cookie. It derives the tenant from that login on each issuance. A request body cannot choose another tenant. The iframe receives a scoped URL. React receives only viewer props. Selecting a chart in [app.jsx](app.jsx) controls rendering, never authorization. Use separate dashboards for separate audiences.

[verify.mjs](verify.mjs) checks the source totals, actual UI, CSV, chart requests, denied operations and revoked tokens. [setup.mjs](setup.mjs) pins the public image. The fixture uses public sample credentials and in-memory logins for 15 minutes, with five-minute viewer sessions. Choose a view to request a fresh session. Never deploy these accounts or point this sample at private data. Integrate your identity provider with the [OIDC host](https://flashboard.mintlify.app/embedding), enforce current membership on renewal and review [deployment boundaries](https://flashboard.mintlify.app/readiness).
