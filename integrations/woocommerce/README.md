# Store reports for WooCommerce

[Download the WordPress plugin](https://github.com/NexusFox88/FlashBoard/releases/download/woocommerce-v0.1.0/flashboard-woocommerce.zip) · [中文安装指南](README.zh-CN.md)

A store manager opens **WooCommerce → Store reports** to see orders, refunds and the amount left after refunds. Choose the order currency and the last 7, 30 or 90 calendar days. A sale in EUR never increases the USD total. Filter by order status to reconcile the daily chart with the table.

FlashBoard maintains this plugin independently. It is designed for a WordPress operator running multiple shops on one trusted network, with a shared database and a self-hosted FlashBoard service. It does not combine stores into a network total. The ZIP installs the WordPress part. The operator also needs WP-CLI and permission to create a restricted database reader.

## How to check a number

A completed $120.25 order with a $20.10 refund contributes $100.15. Add a $30.10 processing order and a fully refunded $25 order. The report shows **3 orders, $175.35 ordered, $45.10 refunded and $130.25 left**. The refund belongs to the original order date, even if it arrived a week later.

| What the report counts | Rule                                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Orders                 | WooCommerce shop orders currently processing, completed or refunded. Cancellations and pending payment are excluded.                   |
| Amounts                | Order totals after discounts, including shipping and tax. Refund amounts come from WooCommerce refund records. No currency conversion. |
| Dates                  | Creation date in the store time zone, including today. The daily chart shows days with orders.                                         |
| Data freshness         | The sync time appears above the frame. A refund, correction or status change appears after the next successful sync.                   |

Use the payment processor's ledger for payout dates and fees. This report cannot reconcile cash movement or convert currencies. It accepts three-letter uppercase currency codes and nonnegative amounts with up to eight fractional digits.

## Install on a network

Use WordPress with WooCommerce active on each participating site, PHP 8.1+, MySQL 8 and FlashBoard 0.8.1. Run WP-CLI in the WordPress directory as the PHP service user. Test on a staging network first.

1. **Install the ZIP.** In Network Admin, open Plugins → Add Plugin → Upload Plugin. Select the ZIP above. Activate the plugin only on participating shops. With WP-CLI you can install it once and activate it per site.

   ```sh
   wp plugin install /path/to/flashboard-woocommerce.zip
   wp plugin activate flashboard-woocommerce --url=https://shops.example.com/north/
   wp plugin activate flashboard-woocommerce --url=https://shops.example.com/south/
   ```

2. **Choose a private location.** Create a directory outside the web root owned by the PHP service user with mode 0700. In `wp-config.php`, before WordPress loads, add the following definition. Leave the file itself absent. Setup creates it with mode 0600.

   ```php
   define( 'FLASHBOARD_WC_CONFIG', '/srv/private/flash/store.json' );
   ```

3. **Sync each store.** The command reads orders through the WooCommerce API in batches of 100. The first run creates a reporting table under the network's base prefix. The WordPress database user needs permission to create tables and temporary tables. The command prints the actual table name.

   ```sh
   wp flashboard sync --url=https://shops.example.com/north/
   wp flashboard sync --url=https://shops.example.com/south/
   ```

4. **Limit database access.** Create a dedicated database user for FlashBoard, restricted to the service host. Grant SELECT on the one reporting table. Substitute the database, prefix and account from your installation.

   ```sql
   GRANT SELECT ON `wordpress`.`wp_flashboard_sales` TO 'reports'@'BI_HOST';
   ```

   Only site ID, currency, order day, status and amounts are in the reporting table. The reader can access those fields across the network. Keep the FlashBoard operator and WordPress network in the same trust boundary. Use separate instances for mutually untrusted operators.

5. **Connect FlashBoard once.** Use a dedicated HTTPS origin for the [FlashBoard service](https://github.com/NexusFox88/FlashBoard/blob/main/docs/DEPLOYMENT.md). Set its `PUBLIC_APP_URL` to that origin. Set `EMBED_PARENT_ORIGINS` to a JSON array of the exact WordPress admin origins, for example `["https://shops.example.com"]`. If WordPress restricts frame sources, allow the FlashBoard origin there too.

   Set `FLASHBOARD_URL` to the same origin without a trailing slash. Inject `FLASHBOARD_ADMIN_TOKEN` and `FLASHBOARD_READER_URL` into the setup process from your secret manager. The reader URL has the form `mysql://reports:ENCODED_PASSWORD@db.example.com/wordpress?tls=verify`. The database name must match WordPress. Only use a trusted CLI environment, since WordPress loads other active plugins in the same process.

   ```sh
   wp flashboard setup --url=https://shops.example.com/north/
   unset FLASHBOARD_ADMIN_TOKEN FLASHBOARD_READER_URL
   ```

   Setup registers a connection, dataset and dashboard. The file stores a connection-scoped viewer issuer, not the bootstrap token. If provisioning fails midway, remove any partially created resources in FlashBoard before retrying.

6. **Verify and schedule.** Sign in as a shop manager who belongs to that site and has `view_woocommerce_reports`. Open Store reports, check one day's totals, change currency and confirm a customer has no access. Schedule the sync command for each participating store using your existing system scheduler. Choose an interval longer than the measured run time. Each sync rebuilds 90 days and swaps only that store's rows. This is a batch report. Large shops should measure database load before scheduling.

## Operate and remove

- Each viewer lasts 90 seconds. Click **Refresh report** to recheck access. Changing signed filters replaces earlier views for the same user and site. The dashboard allows filtering and disables detail and CSV operations.
- On a role change, membership removal or logout, the plugin requests revocation for the affected site. If that request cannot reach FlashBoard, existing grants can last until expiry. Already displayed values cannot be recalled. Do not cache authenticated admin or AJAX responses.
- Before 90 days, supply `FLASHBOARD_URL` and the bootstrap token to `wp flashboard rotate --url=https://shops.example.com/north/`. This replaces the network issuer and requests revocation of the old one. If revocation fails, check the service credential list and revoke the superseded ID.
- To retire one shop, stop its scheduled sync, deactivate its plugin, let outstanding viewers expire and remove its rows by `site_id`. To retire the network, revoke the issuer, remove the dashboard, dataset and connection, revoke the reader, remove the private file and then delete the reporting table. Deactivation alone does not delete data.
