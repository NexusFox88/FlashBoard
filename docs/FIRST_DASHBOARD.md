# Your first embedded dashboard

Build a working dashboard, then open it inside a separate application. You will query a real SQLite database, filter the charts, export rows and see how the application restricts a viewer to their own workspace.

![An embedded revenue dashboard](brand/tutorial-dashboard.png)

The example uses synthetic orders for two tenants. Acme has **4,000** in revenue; Beta has **9,000**. Your preview shows Acme only. No database account, API key or configuration editing is required.

## 1. Create the example

You need **Node.js 22.20 or newer** and **Docker with Compose running**. The first run downloads the FlashBoard service image.

```sh
npx --yes @flash_board/cli@0.1.3 demo analytics-demo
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

## 3. Let your agent change the dashboard

From the `analytics-demo` directory, install the CLI for your agent and the FlashBoard Skill:

```sh
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.1.3
npx skills add NexusFox88/FlashBoard --skill flashboard
```

Open your coding agent in the `analytics-demo` directory and ask:

> Use FlashBoard to inspect my existing Orders dataset and Revenue overview dashboard. Add a chart showing order count by country. Keep the existing country filter and the tenant_id authorization field. Validate the update, then verify it in the embedded preview. Read the private service configuration from .flashboard.env; do not print credentials.

The generated `.flashboard.env` contains the service connection for the Skill. The agent authors through the API; it does not need another model account or a separate FlashBoard login.

## 4. Connect your own application

For an application with existing login, follow [Embed in your app](EMBEDDING.md). The runnable OIDC example includes sign-in, callback validation, server-side tenant permissions, renewal and sign-out.

For your own data, choose a [database connector](CONNECTORS.md), provide a read-only connection privately and ask the agent to inspect its catalog before creating a dataset. The sample database is not used as a fallback when your real connection fails.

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
