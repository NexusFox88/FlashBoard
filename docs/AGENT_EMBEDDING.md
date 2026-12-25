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

Download the [Next.js example](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz) into an empty directory and extract it. With Node.js 22.20+ and Docker Compose, run the following in the extracted folder.

```sh
npm ci
npx playwright install chromium
npm test
```

Choose Ada and filter the custom chart to US. Expect $2,600 for Acme and $4,000 in the independent all-market iframe. Switching to Ben should clear the filter and show $9,000. [Check the SQL counts](QUERY_ANALYTICS.md) to distinguish a view toggle from a new authorized query.

The [fixture](../examples/next-postgres/provision.mjs) uses the same scoped SDK operations an agent would use. It needs no model account. The operator registers PostgreSQL, the author creates the model and dashboard, and the operator revokes the author before starting Next.js. Listing connections with that revoked credential must return 401.

At both viewport widths the [test](../examples/next-postgres/verify.mjs) checks the Next.js documents, scripts and API traffic for the seven generated server credentials and keys. It also tests a forged tenant (400), a private metric (403), and replay after switching accounts (403). This test checks literal values on the tested paths. It does not audit a production app or detect every possible encoding.

[Inspect the runnable integration](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/) · [Use a real Supabase login](https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/) · [Create an embed session](embed/create-embed-session.md)
