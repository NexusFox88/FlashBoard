# Your first embedded dashboard

Build a revenue dashboard and open it inside a separate web page. You will connect a real SQLite database, save interactive charts and verify that the embedded view shows only one customer's data.

This tutorial uses **synthetic order data**. It runs real database queries; it does not need access to your production database. After it works, use [your own database](DATA_SOURCES.md) and [your application's login](EMBEDDING.md).

![Revenue overview showing Acme revenue of 4,000](brand/tutorial-dashboard.png)

The screenshot uses the tutorial’s synthetic orders, scoped to Acme. The iframe is expanded to show the dashboard.

## Before you start

Have Node **22.20+**, Docker Engine with Compose, and your Claude/Codex project open. Use an empty project directory for this tutorial. Ports 4170 (FlashBoard) and 4175 (preview app) should be free.

Install the Skill and CLI:

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
npm install --registry=https://registry.npmjs.org @flash_board/cli@0.1.2
```

The installer prints the Skill directory. The commands below use `<SKILL>` for that absolute directory; ask your agent to resolve it. Reload the agent session if the Skill is not discovered.

## 1. Prepare the service and sample data

```sh
npx --no-install flashboard deploy analytics-service
node <SKILL>/scripts/create-demo-source.mjs analytics-service/reporting/orders.db
```

The first command generates private instance keys. The second creates a new SQLite file containing five orders for two customers. It refuses to replace an existing file.

In `analytics-service/compose.yaml`:

- Set `image` to `ghcr.io/nexusfox88/flashboard:0.1.2-native`.
- Remove the two `UPSTREAM_SCHEMAS` and `UPSTREAM_TIMEOUT_MS` environment entries.
- Add `- ./reporting:/sources:ro` under the service's existing `volumes`, keeping `metadata:/data`.

Start the service:

```sh
docker compose --project-directory analytics-service config --quiet
docker compose --project-directory analytics-service up -d
```

Save this non-secret sample connection in `.flashboard.env` in the project root. Exclude that file from Git before later adding any real credentials:

```dotenv
FLASHBOARD_CONNECTION_STRING=sqlite:///sources/orders.db
```

**Expected:** `node <SKILL>/scripts/flashboard.mjs doctor` succeeds. The database path is inside the container; it is not your laptop's path. If startup fails, check `docker compose --project-directory analytics-service ps` and [troubleshooting](TROUBLESHOOTING.md).

## 2. Ask your agent to build the dashboard

Use this request in the same project:

> Use the flashboard skill. The service is in analytics-service and the sample SQLite connection is in .flashboard.env. Inspect the orders table. Create a revenue dashboard with a total revenue metric, monthly revenue line chart, revenue-by-country bar chart and order-details table. Add a country filter and CSV export. Register tenant_id as a reporting field for row permissions. Check the sample totals before saving. Save the dashboard ID and credential-free definitions in this project.

The agent should discover `main.orders` and expose `id`, `tenant_id`, `ordered_at`, `country` and `revenue`. It should reuse the connection on retries.

**Expected:** all five orders total **13,000**. This is an admin authoring check, before tenant restrictions. The values are illustrative revenue units, not a currency conversion example.

## 3. Open a customer-scoped iframe

Ask:

> Generate a new analytics-host for the saved dashboard. Create policy.json with tenant_id equal to acme. Use the Skill's configure-host.mjs to transfer private configuration locally. Start the host and verify the iframe. This is a fixed-policy local preview, not a login system.

The policy file is:

```json
[{ "field": "tenant_id", "op": "eq", "value": "acme" }]
```

The agent runs these commands with the actual saved ID:

```sh
node <SKILL>/scripts/flashboard.mjs init analytics-host
node <SKILL>/scripts/configure-host.mjs analytics-host DASHBOARD_ID policy.json
npm --prefix analytics-host start
```

Open **http://127.0.0.1:4175**. Keep the host process running. The configuration helper reads instance credentials locally, creates a private host `.env`, and refuses to overwrite one.

**Expected:** the iframe shows **4,000**, not 13,000. The `beta` customer's 9,000 order must be excluded from every chart and export.

## 4. Check the interaction

| Action                   | Expected result                                            |
| ------------------------ | ---------------------------------------------------------- |
| Select country `US`      | Acme revenue becomes **2,600**.                            |
| Clear the country filter | Revenue returns to **4,000**.                              |
| Open order details       | Four Acme orders; no Beta order.                           |
| Export the details table | The same permitted rows, subject to the query's row limit. |
| Resize the page          | Charts remain usable at narrow widths.                     |

To check renewal quickly, stop only the tutorial host, set `SESSION_TTL_SECONDS=30` in its private `.env`, and restart it. Select `US` and leave the view open through renewal: it should stay scoped to Acme and retain the filter. Restore 900 seconds after the test.

If a result differs, ask the agent to inspect the saved query and policy. Do not remove the tenant restriction to make the chart load.

## 5. Move into your application

You now have a saved dashboard and a working iframe host. The next step is to replace the fixed preview policy with your application's verified identity and permissions. Follow [Embed in your application](EMBEDDING.md).

For your own database, replace the sample connection with a read-only source and inspect its real schema before reusing any definitions. The sample's table names and metric meanings are not requirements for your data.

When finished with the tutorial, stop its host and run `docker compose --project-directory analytics-service stop`. The database file, saved definitions and metadata remain available for your next session.
