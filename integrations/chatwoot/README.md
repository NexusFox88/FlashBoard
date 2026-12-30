# Customer orders for Chatwoot

[中文安装指南](README.zh-CN.md) · [Source](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/chatwoot)

Open **Order history** beside a Chatwoot conversation. See order count, gross USD value, daily totals and order references for that contact. Filter by status without leaving the inbox. This independent Dashboard App is maintained by FlashBoard.

## Try it with a local inbox

Use Node 22.20+ and Docker Compose v2 on a development machine. Allow space for Chatwoot, PostgreSQL with pgvector, Redis and FlashBoard. No existing account, API key or source checkout is required.

```sh
npx --yes @flash_board/chatwoot@0.1.0 demo
```

1. Sign in at the printed local URL with the disposable login shown in your terminal. Open the first conversation link in the same tab and click **Order history**. Paste the one-time pairing code. Press Enter in the terminal for another.
2. Alex has two orders worth $160 in total. Filter **Order status** to `paid` for $120. An order for $9,900 with the same contact ID in another account is excluded.
3. Open the other two links in that tab. Mina has $315 and Sam has no orders. Disconnect when finished. Ctrl+C removes the disposable stack and data. Downloaded images remain cached.

The example uses synthetic orders, Chatwoot 4.21.0 and FlashBoard 0.8.1. Only loopback ports are published. Treat the terminal output as private. If the process is killed, inspect the printed project with `docker compose ls` before cleaning up only that project.

## Use your own store

Run one process and one private directory per Chatwoot account, on a trusted machine. Use a dedicated app HTTPS origin and a separate FlashBoard HTTPS origin. Allow **both** the Chatwoot and app origins in FlashBoard's `EMBED_PARENT_ORIGINS`, e.g. `["https://support.example.org","https://orders.example.org"]`. Allow the app in any Chatwoot frame policy. Forward the app origin to 127.0.0.1:4297 without stripping Origin or CSP headers. Disable request body logging and apply request limits at your proxy.

Expose this contract on the **store** database. Replace the source relation and fields with your actual mapping. Chatwoot does not include an order ledger. Never infer a contact from email alone.

```sql
CREATE VIEW public.chatwoot_orders AS
SELECT chatwoot_account_id::text AS account_id,
       chatwoot_contact_id::text AS contact_id,
       reference::text AS order_ref,
       (placed_at AT TIME ZONE 'UTC')::date AS ordered_on,
       status::text AS order_status,
       amount_usd::numeric(12,2) AS total_usd
FROM sales.orders;
GRANT SELECT ON public.chatwoot_orders TO report_reader;
```

Use one row per (account_id, order_ref), one contact per order, UTC dates and USD only. The sum includes all statuses until filtered. Use an isolated read-only role and a database URL reachable **from FlashBoard**. The table and daily chart are grouped query results subject to server row limits, not a paginated order export.

```sh
npm install --save-exact @flash_board/chatwoot@0.1.0
export CHATWOOT_REPORT_DIR="$HOME/.flashboard-chatwoot"
export CHATWOOT_ORIGIN=https://support.example.org CHATWOOT_ACCOUNT_ID=1
export APP_ORIGIN=https://orders.example.org FLASHBOARD_URL=https://bi.example.org
# Inject ADMIN_TOKEN and DATABASE_URL through your secret manager.
npx flashboard-chatwoot install
unset ADMIN_TOKEN DATABASE_URL
# Inject CHATWOOT_ADMIN_TOKEN for this command only.
npx flashboard-chatwoot register
unset CHATWOOT_ADMIN_TOKEN
PORT=4297 npx flashboard-chatwoot serve
```

Run install once with an empty private directory (0700). It creates a connection, dataset, dashboard and 30-day connection-scoped embed issuer. Only the issuer and non-secret configuration persist in config.json. Inspect partially created resources before retrying on failure. Register is repeatable. If the tab is missing, reload Chatwoot and check Dashboard Apps.

On the same server, in a trusted operator shell, inject the signed-in agent’s personal `CHATWOOT_AGENT_TOKEN` and run `npx flashboard-chatwoot pair` with the same report directory. Give only the five-minute code to that agent through a private channel. Do not share admin tokens or grant agents shell access to the report directory. Pair again after a restart or an hour. Use a dedicated browser profile per agent.

## Access and operation

The parent frame tells the app which conversation is open. On each viewer grant, the service checks the agent's profile and reads that conversation through the Chatwoot API under their permissions. It signs the verified account and contact into both row restrictions. Any agent with access to a conversation can see that contact's **entire** account order history. Do not deploy if your policy requires additional order-level entitlement.

The one-time handoff is encrypted on disk. Agent tokens stay in server memory after redemption. The browser holds a tab-scoped session handle and a short-lived viewer. A viewer lasts up to 90 seconds. Refresh checks access and resets filters every 75 seconds. Disconnect revokes the active viewer. A Chatwoot logout is not a synchronous revocation signal. For a shared workstation, disconnect before signing out and close the tab.

Before day 30, inject ADMIN_TOKEN and run `npx flashboard-chatwoot rotate`, then restart serve. Check that the previous issuer was revoked. To remove the tab run `npx flashboard-chatwoot unregister` with CHATWOOT_ADMIN_TOKEN, stop serve, revoke the issuer and remove the dedicated dashboard, dataset and connection in dependency order. Unregister leaves database objects untouched.
