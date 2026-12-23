# @flash_board/cli

Build embedded analytics dashboards with Claude Code, Codex or MCP. Connect a database, verify metrics and generate a host integration.

[Working example](https://flashboard.mintlify.app/mcp-integration) · [Install FlashBoard](https://flashboard.mintlify.app/installation) · [Source](https://github.com/NexusFox88/FlashBoard)

[FlashBoard](https://nexusfox88.github.io/FlashBoard/) · [Test two tenants in one iframe](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/)

JSON command-line interface for agent-authored embedded analytics. Requires Node 22+. Your own Claude/Codex or another coding agent runs the CLI; FlashBoard does not host a model or agent runtime.

## Installation and discovery

Install `npm install @flash_board/cli@0.4.2`. For offline installation, use matching schema, client and CLI archives from the verified release bundle. Run commands from the application project where the CLI is installed:

```sh
npx --no-install flashboard version
npx --no-install flashboard help
npx --no-install flashboard init analytics-host
```

version/--version returns the installed CLI and Node/platform versions without credentials or a service connection. help returns JSON command syntax. init creates a new host directory containing a dependency-free Node backend, iframe frontend, configuration template, AGENTS.md and editable authoring examples. Existing destinations are never overwritten. It does not deploy FlashBoard, create source tables or authenticate users.

Run `flashboard demo analytics-demo` for a local sample. To [compare from a host toolbar](https://flashboard.mintlify.app/first-dashboard#compare-from-the-host-toolbar), run `flashboard demo-controls comparison-demo` and then `cd comparison-demo/host && npm start`. Both require Node 22.20+ and Docker Compose. Keep the simulated role selector local.

## Execution environment

Supply FLASHBOARD_URL, FLASHBOARD_ADMIN_TOKEN and, when registering a connection, FLASHBOARD_CONNECTION_STRING through the agent's execution environment. The connection URI must use a dedicated read-only source identity and be reachable from the FlashBoard server. Do not paste secrets into prompts, argv, logs or browser variables. The CLI does not auto-load .env files; the generated host loads its own .env only when starting that backend.

BASE_URL, ADMIN_TOKEN and PG_CONNECTION_STRING remain legacy fallbacks. FLASHBOARD_TOKEN takes priority over administrator tokens for all API commands. For scoped chart verification, use it with FLASHBOARD_ORIGIN (the renderer document origin); unset the override before returning to administrator authoring. A scoped failure is not a reason to switch to admin for that viewer check.

## Authoring workflow

Read the generated AGENTS.md and authoring/README.md, then:

1. Run health and connectors. Inspect actual installed routes/capabilities; unknown capabilities do not certify support.
2. Run connect with a display name, save its returned connection ID and inspect the actual catalog. Names are not unique.
3. Adapt authoring/dataset.json to real tables, reporting fields and required authorization fields; replace placeholders and create the dataset.
4. Adapt query/dashboard examples to that dataset. Fetch live input formats with schema query/dashboard/dataset. Run query validate, then a bounded real query. Run dashboard validate locally and dashboard check against the service before creating the dashboard.
5. Save the returned dashboard ID and updatedAt. Validate scoped chart results, filtering and export with the intended row policy.
6. Configure the generated host, or integrate session signing into the user's authenticated backend. Derive row restrictions from trusted permissions and verify the actual iframe, renewal and tenant isolation.

Commands accept a JSON file or `-` for stdin, limited to 1 MiB of UTF-8 bytes per document. Oversized input returns INPUT_TOO_LARGE before parsing or submitting it; send definitions, not database dumps. The server independently enforces its serialized request-body limit. stdout is JSON; failures use JSON stderr and exit code 1. Never log embed command output: it contains bearer credentials. Follow help for exact positional arguments; there is no generic --dry-run/--force option. Surplus arguments are rejected before writes.

## Review existing definitions in Git

On matching development builds, [test your dashboard](https://github.com/NexusFox88/FlashBoard/blob/main/docs/ANALYTICS_TESTS.md) with `flashboard test` or MCP `flashboard_test`. A new project `apply` requires the reviewed assertions to pass with private viewer grants.

Version 0.4.2 supports `flashboard pull dev`, `flashboard validate` and `flashboard plan dev`. Check `flashboard help` first. The commands use a local `analytics/` directory. Pull writes all visible definitions, including SQL and filter literals. Review the files for sensitive data before committing. Offline validation never executes SQL and planning never changes the server. See the [CLI guide](https://github.com/NexusFox88/FlashBoard/blob/main/docs/reference/CLI.md) for environment mapping and drift handling.

Version 0.4.2 also supports a [private preview and coordinated publication](https://github.com/NexusFox88/FlashBoard/blob/main/docs/RELEASE_WORKFLOW.md#preview-and-promote-a-git-change). Use a restricted developer identity to preview. Apply or roll back with a separate publisher and the digest from the protected approval.

## Recovery and maintenance

CONNECTION_SETUP_INCOMPLETE means connect already saved a connection. Use details.connectionId and the resume argument arrays to repair/test/discover it, rather than rerunning connect and creating duplicates. A lost registration response may leave persistence unknown: inspect connections list before retrying.

For dashboard edits, pass a complete input definition without response-only id/createdAt/updatedAt fields. Use `dashboard update ID file --if-revision OBSERVED_UPDATED_AT` to protect against concurrent edits. Reload after conflicts. Edits and revocation invalidate existing embed sessions; obtain new ones only after checking permission.

chart export writes CSV to a new private file and refuses overwrite. Check truncation; it exports the bounded authorized query result. Delete resources in dependency order only when intended: dashboard, dataset, then connection. These operations remove FlashBoard metadata, not source database tables.

The generated host is loopback-only with a fixed configured policy and no application login. Move signing behind your own authentication before multi-user deployment. Service deployment, source grants, backups and encryption-key management remain operator responsibilities.

Optional FLASHBOARD_TIMEOUT_MS sets a per-request deadline from 1 to 300000 milliseconds, including response body reading. Use decimal digits only; invalid values fail before network requests. If omitted, the existing transport-default behavior remains. REQUEST_TIMEOUT does not prove that a write was cancelled; inspect saved state before retrying. No automatic retries are added. The connect command contains several requests, so this is not a total command deadline; a timeout after registration can appear inside CONNECTION_SETUP_INCOMPLETE and its resume instructions. Offline help/version/init/validation do not use this network setting.

## Read-only connection diagnostics

With the API URL and admin token configured, run `npx --no-install flashboard doctor`. It checks health, authenticated connector inventory access and authoring-schema discovery in order. It requires status=ok, structurally valid connector IDs/schemes and discovery of the five core input schemas; a 200 response containing an incompatible body fails with cause INVALID_RESPONSE. Additional response fields and schema names are allowed. Success returns ok, the passed stages, writesPerformed=false and databaseExecuted=false. It does not register resources, connect to reporting databases, execute SQL, mint sessions or verify browser origins. Run connector/catalog discovery, a bounded query and real embed acceptance separately.

A failed step returns DIAGNOSTIC_FAILED on JSON stderr with a nonzero exit code. details identifies stage, preceding passed checks, the underlying error code and a retry command array. Raw upstream messages and details are not copied into this diagnostic. Missing credentials or invalid CLI configuration still fail before the checks. FLASHBOARD_TIMEOUT_MS applies independently to each request. Use an admin token: a scoped viewer token cannot perform discovery. There is no automatic retry or repair.

The JSON result of init identifies two integration paths. integrations.localStarter describes the loopback preview with no application login; integrations.existingApplication points to the backend adapter, browser renewal controller and authenticated integration guide, and lists the application-owned requirements. license points to the generated MIT notice. Referenced file paths are relative to directory. The older authoring, guide and next fields remain available. Initialization generates files only: it neither configures authentication nor grants access to a dashboard.

## Generate an image-based deployment

`flashboard deploy NEW_DIRECTORY` creates a private deployment directory with a pinned registry-image Compose file, a private .env containing three independently generated keys, .gitignore and operator README. It performs no network request and starts no containers. Existing directories and surplus arguments are rejected. The result identifies the compose/configuration/guide paths and reports started=false; it never returns secrets. Review the generated guide, then run docker compose pull and docker compose up -d from that directory after the referenced image version is published.

This deploys the BI service. Use init separately inside your application to create the authenticated-backend adapter and iframe starter. Preserve the deployment directory and encryption key on upgrades; creating another deployment is not an in-place upgrade or data migration.

## New in 0.2.2

Run `flashboard schema draftEmbed`, then `flashboard drafts embed DRAFT_ID review.json NEW_PRIVATE_FILE`. Keep the signed URL on the review path. Reissue after edits. See [draft review](https://flashboard.mintlify.app/releases#review-the-draft-in-your-app) and [comparison drill](https://flashboard.mintlify.app/drilldown#compare-the-rows-behind-two-periods).

## Order actions and private links in 0.3.1

Use the [iframe integration guide](https://flashboard.mintlify.app/embedding#open-an-order-from-a-dashboard-row) for signed `openOrder` actions and private bookmarks. Your application supplies the order endpoint, verified login and per-user view store. Check the first query after restoring and test a different account.
