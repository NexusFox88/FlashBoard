# Embed a dashboard with a coding agent

How can Codex or Claude Code add a customer dashboard to an existing SaaS without seeing the database password? Register the read-only database in FlashBoard outside the agent workspace. Let the agent create a dashboard against that connection ID. Only your authenticated backend can issue the viewer grant in this setup.

## Split the work before handing it to the agent

| Who                 | What to give them                                                                              | How to check the boundary                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Operator            | Bootstrap access to [register the source](QUICKSTART.md)                                       | Keep the password, connection URI and bootstrap token outside the agent runtime.                       |
| Coding agent        | [An author credential](SERVICE_CREDENTIALS.md#create-a-credential) for one existing connection | It can validate and save a dashboard. A request to create a viewer session must fail with 403.         |
| Application backend | A separate credential limited to `embeds:write` and that connection                            | Read the current membership from your server. Refuse unsigned requests and caller-supplied tenant IDs. |
| Customer browser    | An expiring iframe URL or headless viewer token                                                | Replaying either grant after logout must fail. Treat both as secrets.                                  |

An author allowed to execute queries can read data on the authorized connection. Give it a development replica or approved views if customer records cannot go to your model provider. A process with shell access can read files and environment variables available to it. Keep the operator and issuer in separate runtimes, even if the app and the agent share a repository.

## Hand off a scoped task

[Configure MCP](MCP.md) or [use the CLI](CLI_WORKFLOW.md) with the author credential. Supply a connection ID and approved fields. Here is the task for the five-order example.

> Use the registered reporting connection. Check the orders dataset and define revenue as SUM(amount) in whole dollars. Save total revenue and revenue by country. Inspect the dashboard dependencies. Wire the iframe to our existing server-side session endpoint. Do not register a database or issue viewer grants. Return the dashboard ID and the tests you ran.

Review the dataset grain and query results before enabling the issuer. The [server route](../examples/next-postgres/app/api/viewer/route.js) uses separate opaque keys for the iframe and the custom chart. Replace the fixture's two account buttons with your real login. Check membership on each issuance and renewal. On membership changes, [revoke the affected grants](embed/revoke-user-access.md) and deny new ones.

## Reproduce the boundary

Start with an empty directory, Node.js 22.20 or later and Docker Compose v2. For all three HTTP clients, also install Bash, curl, jq and Python 3. The sample starts isolated services and uses synthetic orders. It needs no account with a model provider.

```sh
mkdir orders-report && cd orders-report
curl -fsSL https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz -o example.tar.gz
tar xzf example.tar.gz
npm ci
npx playwright install chromium
node run.mjs --http
npm test
npm start
```

The HTTP run exercises [three viewer clients](embed/viewer-http.md). The browser run uses two viewport widths. Each finishes on its own. For the last command open the local address printed in the terminal. Press Ctrl+C to remove the sample services.

| Action                           | Expected outcome                     | If it differs                                                                               |
| -------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| Sign in as Ada                   | GB 1,400 and US 2,600                | Compare [the seed rows](../examples/next-postgres/orders.sql) with the tenant on the server |
| View the same result as a table  | Zero additional reporting aggregates | Check whether the presentation toggle remounts the data loader                              |
| Change account                   | Both views show Ben's 9,000          | Discard the previous result and renew both grants                                           |
| Replay an old grant after logout | FlashBoard returns 403               | Check revocation before redirecting to the login page                                       |
| Ask for a new grant signed out   | The app returns 401                  | Check the server session lookup                                                             |

Choose Ada and filter the custom chart to US. Expect $2,600 for Acme and $4,000 in the independent all-market iframe. Switching to Ben should clear the filter and show $9,000. [Check the SQL counts](QUERY_ANALYTICS.md) to distinguish a view toggle from a new authorized query.

The [fixture](../examples/next-postgres/provision.mjs) uses the same scoped SDK operations an agent would use. It needs no model account. The operator registers PostgreSQL, the author creates the model and dashboard, and the operator revokes the author before starting Next.js. Listing connections with that revoked credential must return 401.

At both viewport widths the [test](../examples/next-postgres/verify.mjs) checks the Next.js documents, scripts and API traffic for the seven generated server credentials and keys. It also tests a forged tenant (400), a private metric (403), and replay after switching accounts (403). This test checks literal values on the tested paths. It does not audit a production app or detect every possible encoding.

## Port the example to your application

1. Open [the viewer route](../examples/next-postgres/app/api/viewer/route.js). Keep your own sign-in flow. Replace the fixture accounts and in-memory login sessions with your authenticated session and a membership lookup on each grant request. Never deploy the sample account selector as authentication.
2. In that route, derive `tenant` and the allowed application origin on the server. Use the scoped issuer from your secret store. The `iframe` action returns a URL. The `custom` action returns a viewer token, service URL, dashboard ID and view ID for your chart. Enable only the path you use.
3. Follow [the page component](../examples/next-postgres/app/page.jsx) when changing accounts. Clear the previous rows immediately. Give the iframe and custom chart distinct access keys so replacing one grant cannot invalidate the other by accident. Revoke both on logout.
4. Port the negative cases in [verify.mjs](../examples/next-postgres/verify.mjs) to your login tests. Keep the old tab open, remove membership from another session and repeat the read with the old grant. Test fresh issuance separately. A redirect alone proves neither check.

[Inspect the runnable integration](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/) · [Use a real Supabase login](https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/) · [Create an embed session](embed/create-embed-session.md)
