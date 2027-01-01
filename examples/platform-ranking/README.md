# Filter a Recharts leaderboard before taking the top ten

[Try the ranking counterexample](https://nexusfox88.github.io/FlashBoard/recharts-platform-ranking/) · [中文实测](https://nexusfox88.github.io/FlashBoard/zh/recharts-platform-ranking/)

Mina scores 360 points. She misses the global top ten and wins on Forum. A filter applied to the ten visible users cannot recover her. Click a platform in the existing chart to recompute a single leaderboard while the global chart, reward count and reference rankings stay fixed.

## Run the example

Use Node.js 22.20+ from this directory. The public npm lockfile pins FlashBoard SDK 0.7.0. Express, Recharts and an in-memory PostgreSQL database (PGlite) run locally. No BI service, account or cloud credentials are needed.

```sh
npm ci
npm test
npm start
```

1. Open [the Bearer example](http://127.0.0.1:4391/). Check that all ten rows match the independent global result. Ari leads with 1,000.
2. Click **Forum**. Mina leads with 360. Fay and Noa tie at 110. The dash in the Global column means outside the original ten.
3. Select **Video** and then **All platforms**. Bea leads on Video. Ari returns on reset.
4. Revoke and restore access. Check that the chart and both leaderboards clear together. Repeat with the [cookie example](http://127.0.0.1:4391/?auth=cookie).

All names, scores and roles are synthetic. The loopback server issues temporary demo sessions and simulates role changes. Do not deploy its login or role switches. For a real PostgreSQL server set `RANKING_TEST_PG` to a **disposable test database** before starting or testing. It uses one connection and a temporary table, discarded on disconnect. It never needs a production URL.

## Try one view in your own app

- **Keep your existing reads.** The fixture emulates a platform response wrapped in `platforms`, an array of rewards and a leaderboard wrapped in `top_users`. Compare the IDs and scores with the new report before replacing anything.
- **Reuse the server.** In [ranking.mjs](ranking.mjs), adapt the temporary table and scope predicate to your own schema. Replace the three example platform values in `validRequest` with the platforms your server permits. The workspace column exists only in the fixture. Return the authorized scope on each SQL row as `workspace` for the SDK check, or change the scope definition and row field together. Use your existing pool. Run [attachRanking](server.mjs) after your JSON parser and login middleware. Supply a server-side `authorize(req)` that reloads the current reporting permission and returns `{ viewerId, workspace }` or null. Bind it to the verified session, including the permission revision. A browser filter must never grant access.
- **Keep the order.** Sum likes, shares, comments and views per eligible user after scoping to the selected platform. The fixture excludes missing user IDs, treats null counts as zero and breaks ties by ID. Adjust the demo integer casts for large production counters. The SDK records view uses the numeric SQL position as the key. Do not use a dimension page as a ranking.
- **Choose one client.** For an existing bearer helper, [bearer.mjs](bearer.mjs) calls your own `apiFetch`. For same-origin cookies use `useAnalytics` from `@flash_board/sdk/headless` with controlled filters. It does not inject a bearer token. [app.jsx](app.jsx) includes both paths for comparison.

For a bearer client, keep one loader per mounted view and viewer. Send the platform name, not a chart array index.

```jsx
const board = connectRanking(apiFetch, setRows, onError);
const onBarClick = (entry) => board.select(entry.payload.platform);
const onReset = () => board.select(null);
board.select(null); // Initial load
const dispose = () => board.cancel(); // Call on logout or unmount
```

On denial, remove cached rows from **all** related views. On logout or workspace changes cancel in-flight requests, clear the platform and reset the viewer state. The server rechecks access before returning a result. An idle browser needs a permission-change signal or refresh to learn about remote changes. This example has no production cache or idle-session monitor.

## Check the result

```sh
npx playwright install chromium
npm run test:browser
```

The database test compares all 40 positions against a separate JavaScript calculation. It covers nulls, ties, a foreign workspace, malformed filters, missing login, permission changes and a bearer response arriving after denial. The browser test starts its own server, exercises both transports at 1200 and 390 px, holds a parsed response across a filter change, then revokes access outside the tab and checks the next request and retry. No external application is required.
