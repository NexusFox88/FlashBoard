# Your first embedded dashboard

Build a working dashboard, then open it inside a separate application. You will query a real SQLite database, filter the charts, export rows and see how the application restricts a viewer to their own workspace.

This tutorial uses a local SQLite file. If your app already has a Next.js route and PostgreSQL, [run the two-account test](AGENT_EMBEDDING.md) to check which rows each viewer can see.

![An embedded revenue dashboard](brand/tutorial-dashboard.png)

The example uses synthetic orders for two tenants. Acme has **4,000** in revenue; Beta has **9,000**. Your preview shows Acme only. No database account, API key or configuration editing is required.

## Read the sample before editing it

The five orders include two accounts. Acme's US orders total 1,200 + 1,400. GB adds 800 + 600. Write down **4,000** before applying the country control. Select US, expect **2,600**, then clear the filter. If you see **13,000**, the other account's 9,000 has entered the result. Check the server policy before changing the chart.

## 1. Create the example

You need **Node.js 22.20 or newer** and **Docker with Compose running**. The first run downloads the FlashBoard service image. You can use this tutorial without an agent, model key or existing database.

```sh
npx --yes @flash_board/cli@0.8.2 demo analytics-demo
```

The command chooses available local ports, creates private credentials, mounts the sample database read-only and saves a four-chart dashboard. It prints the application URL and a start command. Existing directories are never overwritten.

```sh
cd analytics-demo/host
npm start
```

Open the URL printed by the host. The port is selected for your machine; use the printed URL rather than assuming `4175`.

The preview is local and has a fixed Acme policy. It is deliberately not a public application or a substitute for user login.

## 2. Check that the data is yours

The first metric should show **4,000**. Enter `US` in **Country**: revenue becomes **2,600**, and the other charts update with the same filter. Clear the filter to return to **4,000**.

Open the Orders table and export CSV. It should contain Acme orders and no Beta rows. The application backend puts `tenant_id = acme` into the signed session; changing a chart filter cannot remove this restriction.

Select **Refresh session**. Your filter should remain selected. The host also renews the session automatically before expiry and shows dashboard/query status separately.

## 3. Optional · Let your agent change the dashboard

From the `analytics-demo` directory, install the CLI for your agent and the FlashBoard Skill:

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.8.2
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Open your coding agent in the `analytics-demo` directory and ask:

> Use FlashBoard to inspect my existing Orders dataset and Revenue overview dashboard. Add a chart showing order count by country. Keep the existing country filter and the tenant_id authorization field. Validate the update, then verify it in the embedded preview. Read the private service configuration from .flashboard.env; do not print credentials.

The generated `.flashboard.env` contains the service connection for the Skill. The agent authors through the API; it does not need another model account or a separate FlashBoard login.

## 4. Connect your own application

For an application with existing login, follow [Embed in your app](EMBEDDING.md). The runnable OIDC example includes sign-in, callback validation, server-side tenant permissions, renewal and sign-out.

For your own data, choose a [database connector](CONNECTORS.md), provide a read-only connection privately and ask the agent to inspect its catalog before creating a dataset. The sample database is not used as a fallback when your real connection fails.

## Compare from the host toolbar

Try this second example if you already have filters in your app. With Docker running, create a new directory from the command line. The CLI starts the matching native image, creates synthetic orders and connects a new iframe to a separate host.

```sh
npx --yes @flash_board/cli@0.8.2 demo-controls comparison-demo
cd comparison-demo/host
npm start
```

Open the printed URL. As **Finance**, select **US**, keep **10th only** and click **Apply to dashboard**. Now choose **10th and 11th** and apply again. Check the bars against **Source totals**, calculated separately from the synthetic orders in SQLite.

![US sales in March total 200 against 100 in February. Only daily revenue ran three times.](brand/comparison-demo.png)

| Selection         | March | February | Daily revenue queries since opening |
| ----------------- | ----: | -------: | ----------------------------------: |
| All markets, 10th |  $170 |     $200 |                                   1 |
| US, 10th          |  $120 |     $100 |                                   2 |
| US, 10th and 11th |  $200 |     $100 |                                   3 |
| EU, 10th and 11th |   $50 |     $100 |                                   4 |

**US revenue · all dates** stays at 350. It and **Order details** each run once. Expand **Dashboard controls** inside the iframe and change Market to US. The outer filter follows. For a custom range outside the presets, the host hides the reference amounts.

Switch **View as** to **Visitor**. The host clears the previous view, resets the totals and checks that the server returns HTTP 403 for order details. The visitor sees summaries without order rows or CSV downloads. The role selector simulates access on localhost. Never deploy it. For real users, [derive permissions from verified login](EMBEDDING.md).

Stop the host with Ctrl+C. From `comparison-demo/service` run `docker compose down`. Keep the generated credentials private.

## Take the dashboard into your application

In your own authenticated host, [open an order](EMBEDDING.md#open-an-order-from-a-dashboard-row) and [return to a saved selection](EMBEDDING.md#return-to-the-same-view-after-closing-an-order). Your application supplies the order route and private view store. The local demo does not create either one.

## Stop and resume

Stop the host with Ctrl+C. From `analytics-demo/service`, stop the service:

```sh
 docker compose down
```

Your metadata and sample database remain. To resume, run `docker compose up -d` in `service`, then `npm start` in `host`. Use `docker compose down -v` only if you intentionally want to delete this example's metadata.

## If something fails

| What you see                     | What to do                                                                                                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DOCKER_UNAVAILABLE`             | Start Docker and check `docker compose version`, then run the command again.                                                                                                                                                                      |
| `TARGET_EXISTS`                  | Choose a new example directory. The CLI never overwrites an existing setup.                                                                                                                                                                       |
| `DEMO_FAILED`                    | The command retains generated files and stops its containers where possible. Run `docker compose up -d` inside its `service` directory to inspect Docker's error. Check registry access and available disk space. Retry setup in a new directory. |
| The host cannot bind its port    | Another process took the selected port after setup. Stop that process or choose a new example directory.                                                                                                                                          |
| Blank iframe or permission error | Keep the generated service and host configuration together. Do not mix dashboard IDs or credentials from different examples.                                                                                                                      |
