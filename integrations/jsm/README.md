# My service report for Jira Service Management Cloud

[Download the Forge project](https://github.com/NexusFox88/FlashBoard/releases/download/jsm-v0.1.0/flashboard-jsm.zip) · [中文安装指南](README.zh-CN.md)

Open the customer portal's user menu and choose **My service report**. Check how many requests met a service target, filter the table to **Missed**, then open a request or export the filtered rows. The report is personal to the signed-in viewer. It is not an organization-wide extract.

Use Jira's [support timeline](https://support.atlassian.com/jira-service-management-cloud/docs/support-timelines-in-the-portal/) for one request. This independently maintained Forge project adds a cross-request review. You deploy it into your own site. The ZIP contains source, a lockfile and installer scripts. It is not a Marketplace installation link. Cloud installation requires your own tenant acceptance.

## Read the numbers

- The scope is **up to 100 most recently active requests** returned for this user and service desk. The portal flags a truncated list. Creation dates use the last 7, 30 or 90 UTC calendar days including today. Do not use a capped view for contractual reporting.
- A running, paused or already overdue clock takes precedence over any earlier cycles. Otherwise only the latest completed cycle counts. One met target and one miss give **50%** even if eight further clocks are paused. No completions gives a dash.
- **No cycle** means the selected metric had no clock. **Not synced** means no matching fresh row. Both are excluded from the denominator. Outcome filters affect the table and CSV. Changing dates also updates the totals and chart.
- Jira checks access again on open, refresh, return to the tab, every minute while visible and before export. Already downloaded files remain with their recipients. CSV contains the key, UTC date and outcome.

## Prepare one service desk

Use a development site first. You need a Jira administrator, a customer-only test login, a service agent with Browse Projects and SLA read access, and at least one recent request with the selected SLA. Approve **one** SLA name and outcome for all customers who can view the corresponding request. This explicit choice is independent of Jira's support timeline visibility. Do not select a private clock.

1. Find the desk ID with [Get service desks](https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-servicedesk/) and the SLA ID with [Get SLA information](https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-request/). Use the numeric SLA ID, not the custom field ID.
2. Run [FlashBoard](https://github.com/NexusFox88/FlashBoard#start-building) 0.8.1 behind an HTTPS origin reachable by Forge. Allow this exact origin in `EMBED_PARENT_ORIGINS`. Forward Authorization and Origin. Use one private snapshot directory mounted read-only into FlashBoard at the **same absolute path**. Run the sync job as the same UID that reads the file. Mount the directory, since a refresh replaces the file. Keep the directory outside the project.
3. Use Node 24.22.1 or newer in the 24.x line, npm and [Forge CLI 16](https://developer.atlassian.com/platform/forge/getting-started/). Unzip into a fresh directory. Load `JIRA_EMAIL`, `JIRA_API_TOKEN` and `ADMIN_TOKEN` from your secret manager in the operator shell only. Use a dedicated agent's API token compatible with [site URL basic authentication](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/). Scoped tokens requiring api.atlassian.com are not supported.

```sh
cd flashboard-jsm
npm ci --ignore-scripts
export JIRA_SITE=https://your-site.atlassian.net
export JSM_DESK_ID=5 JSM_PUBLIC_SLA_ID=13
export FLASHBOARD_ORIGIN=https://reports.example.com
export SNAPSHOT_PATH=/srv/jsm-snapshots/portal.sqlite
export ISSUER_FILE="$HOME/.jsm-issuer.secret"
npm run setup
unset ADMIN_TOKEN JIRA_EMAIL JIRA_API_TOKEN
npm run build
```

Replace the example values. Setup reads the cloud and project IDs, queries the last 91 days and reads SLA cycles per request. It creates a SQLite snapshot, connection, dataset, dashboard and a 90-day `embeds:write` credential restricted to that connection. Keep the printed credential ID for rotation. A failed setup can leave resources in FlashBoard. Inspect and remove unused resources before retrying.

## Install into Jira

```sh
npm install -g @forge/cli@16.2.0
forge login
forge register
forge variables set --encrypt --read-secret-value -e development FLASHBOARD_ISSUER < "$ISSUER_FILE"
forge lint
forge deploy -e development
forge install -e development --site your-site.atlassian.net --product jira
```

Register once and retain the assigned app ID. Review any terms yourself. Keep the issuer outside the app and remove its local copy after secure storage. Only the resolver contacts the configured FlashBoard origin. It uses [Jira as the viewer](https://developer.atlassian.com/platform/forge/access-to-forge-apps-for-unlicensed-users/) and signs a 60-second query scope for that installation, desk, metric, visible issue IDs and snapshot age. No agent, admin or viewer token goes to the browser.

## Check and operate

- Create a test case with two completed targets and one paused target. Use two existing customers with disjoint access. Check the counts, open a key, remove access to one request, and export again. Confirm the removed key is gone. Repeat as a portal-only customer before wider deployment.
- Schedule `npm run sync` from this directory every 15 minutes with the same Jira variables and snapshot path. Serialize runs. The job reads one or more SLA pages per request. Use small desks where the job can finish within the interval. A failed page leaves the old file intact. Results expire after one hour. Monitor nonzero exits and Jira throttling.
- For a search error check the request type field. Set `JSM_REQUEST_TYPE_FIELD_ID` to its numeric custom field ID if your desk uses a different name. A 403 needs an agent and project permissions. If the portal shows no results, check the selected desk, the viewer's visible requests, file permissions, issuer expiry and the last sync.
- Before day 90 issue a replacement credential for the same connection and scope, repeat the encrypted variable and deploy steps, confirm access, then revoke the previous credential. To withdraw a target immediately, revoke the issuer and uninstall the app. Stop the scheduler, delete its snapshot and remove the dedicated dashboard, dataset and connection. Jira issues are never modified.
