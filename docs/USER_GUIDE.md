# Build and embed a dashboard

Start with a question your data can answer. Your agent turns it into charts, checks the numbers and adds an interactive view to your application.

You need the [FlashBoard Skill](QUICKSTART.md) and a [connected data source](CONNECTORS.md). Continue in the same project and agent session so the agent can reuse your connection and application context.

## Start with a customer question

“Which market contributed the most revenue to my account?” needs a sum, a country breakdown and a server-enforced account boundary. Start with [one metric](SEMANTIC_VIEWS.md) shared by the total and the bars. For this additive measure, sum the bars and compare with the total under the same filters. Do not apply that test to medians or distinct customers who can appear in multiple markets.

## Describe the result you want

Tell your agent what you want to learn, which comparisons matter and where the dashboard belongs. For example:

> Use the flashboard skill to add a revenue dashboard to our app’s Analytics page. Show monthly revenue, order count and revenue by country. Add a country filter and a table of order details with CSV export. Use our existing read-only connection. Inspect the schema and check the totals before embedding it.

Include business rules when you know them: whether revenue includes refunds, which order statuses count, and which currency to use. If a field or calculation is ambiguous, the agent should ask rather than invent a definition.

You can also ask for product usage, support volume, inventory or another view of your data. FlashBoard supports metric cards, line charts, bar charts and tables.

## Review the first result

Ask your agent for a working preview and a short explanation of the source tables and calculations. A generated JSON file is not the finished dashboard.

Try changing a filter, opening chart details and downloading a CSV. Compare one total with a trusted report or source query. A chart can render correctly while answering the wrong business question.

| Look at         | Check                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| Metrics         | Do the definitions match your question? Are currency and units clear?                                     |
| Time series     | Are dates ordered? Current time grouping uses UTC.                                                        |
| Filters         | Does selecting and clearing a value update the intended charts?                                           |
| Details and CSV | Do they match the visible result? Export is bounded; a truncation notice means you have a partial result. |
| Small screens   | Can users read the charts and use the controls at your app’s mobile width?                                |

Refine it in the same conversation:

> Keep this dashboard. Exclude cancelled orders from revenue, put monthly revenue first, and use a bar chart for the country comparison. Recheck the total and update the existing dashboard.

The agent should reuse saved resources. You do not need a new connection or dashboard for each revision.

## Put it in your app

Choose the route that matches your project.

### Preview locally

If you want to evaluate the dashboard before integrating authentication, ask:

> Create a local iframe preview of this saved dashboard. Include session renewal and verify filtering and CSV export. Keep the preview bound to localhost.

The agent uses the generated host to serve a local page with the embedded dashboard. This starter has no login; keep it local. It lets you review the interaction before wiring it into your application.

### Embed for signed-in users

For an existing application, specify the page and access rule:

> Embed this dashboard on our Analytics page. Use our existing login. Each customer must see only their own organization’s data; derive the organization from the verified server-side session. Wire up session renewal, clear the view on logout, and verify that one customer cannot see another customer’s rows.

Your application’s backend decides who can view the dashboard and which rows they can see. FlashBoard enforces those restrictions when it runs chart queries. A country filter or a hidden chart is not an access rule.

The iframe is the straightforward integration path. If your application needs a React component, ask the agent to use FlashBoard’s React renderer instead. Both use short-lived sessions issued by your backend; database and admin credentials stay out of the browser.

The generated iframe integration includes renewal and dashboard/query status notifications. Ask the agent to connect those events to your app’s loading or error UI if needed. See the [iframe integration guide](EMBEDDING.md) for the exact host configuration and authentication adapter.

## Make changes later

Keep the dashboard ID and credential-free definitions with your project. In a later session, ask your agent to load the current dashboard before editing it:

> Update our existing revenue dashboard. Add average order value beside revenue, preserve the current customer access rules, and verify the calculation before saving.

Updates invalidate existing embed sessions. Ask the agent to obtain a fresh session and verify that the embedded view shows the saved revision. If source tables change, ask the agent to check the dataset and repair affected charts before updating the dashboard. See [CLI maintenance](CLI_WORKFLOW.md#modify-an-existing-dashboard-safely) for revision handling and schema checks.

## Handoff checklist

Before calling the work done, ask your agent to confirm:

- The embedded view opens in your application, with its saved dashboard ID recorded.
- A real query was checked against a known value.
- Filters, details and CSV work in the browser.
- Session renewal works while a filter is active.
- For customer data, two different users see only their allowed rows, and logout clears the embedded view.
- Any unfinished deployment or authentication work is stated explicitly.

Before making the dashboard public, review [deployment](DEPLOYMENT.md) and [deployment requirements](PRODUCT_READINESS.md). For direct commands, use the [CLI workflow](CLI_WORKFLOW.md).

## Use one market filter across datasets

If revenue uses `country` and targets use `region`, ask your agent to map a single Market control to those two fields and leave unrelated charts unchanged. Both fields must use the same category codes. Click a market in either category chart, check both totals, clear the selection, and verify renewal and CSV with a host-issued session. The [shared dimension tutorial](DIMENSION_FILTERS.md) includes a complete dashboard and CLI/SDK selections.

## Return to a useful view

After selecting a market and applying dates, use **Undo** to restore the last selection or expand **Selection history** to return to an earlier step. **Reset all** restores author defaults and can itself be undone. Renewal preserves this local history; reload and changed controls clear it. Read [exploration history](FILTER_HISTORY.md) for scope, export and permission behavior.
