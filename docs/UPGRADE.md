# Upgrade to FlashBoard 0.8.1

**Authoring tools.** The npm CLI 0.8.2 works with the 0.8.1 service, client and renderer. The in-process SDK 0.7.0 needs no service. Neither update requires a data migration. Both installers share [usage reporting preferences](reference/CLI.md#optional-usage-reporting). Set `DO_NOT_TRACK=1` before launch to suppress the prompt and reporting.

**From 0.8.0** · Upgrade the service and npm packages together. Keep the previous image and data backup. Run `add chart --demo --diff` in a trusted app before installing. Existing routes are left intact. To roll back, review `undo` with the installing CLI before restoring the previous version. Check that switching accounts clears results and that an old session cannot query after logout.

**From 0.7.0** · Keep the previous image digest, packages, keys and an offline copy of the data directory. Test the 0.8.1 service on a copy, then update the CLI, client, React renderer and any cached iframe assets together. Existing dashboards keep their explanation settings.

1. With explanations enabled, select a value. Check its period, filters, unit and formula. Copy its query reference.
2. Run `flashboard query trace REQUEST_ID` with a [scoped backend credential](EXPLAINING_RESULTS.md#investigate-a-changed-total). Check the release and template fingerprint. The viewer must be denied access to the author trace.
3. On a sealed fixture, [verify the original result](EXPLAINING_RESULTS.md#verify-the-original-result) in the same session. On live data, leave the result unverified.
4. To roll back, stop writes, remove calls to `getChartTrace` and `replayOf`, and restore the matching 0.7.0 renderer, SDK, CLI and service. Restore the pre-upgrade data copy with its original keys if needed. Reconcile writes since that copy before reopening traffic. Create fresh sessions and verify the original totals and tenant boundaries.

**From 0.6.0** · Upgrade the CLI, client, renderer and service together. [Operation collection](QUERY_RUNTIME.md#collect-operations) starts disabled. To opt in, set an event count, restart the single writer and issue a dedicated reader. Keep the journal on the persistent volume. Drain the collector before replacing that volume. Before downgrading, revoke the operations credential and remove the retention setting. Restore your pre-upgrade metadata copy if the older service cannot read the new scope.

**From 0.5.0** · Inspect which charts a metric change affects. Require independent checks on sealed SQLite or DuckDB data with `RELEASE_PROTECTION_DIR`. Embed a single chart with `@flash_board/react/chart` or share one result across renderers with `@flash_board/react/hooks` and `@flash_board/client/viewer`. Upgrade the CLI, renderer and service together. Preserve a pre-upgrade copy and the original secrets. Protection is opt-in. Freeze writes before reverting to a server without the review gate. Replace subpath imports before downgrading the SDK.

**From 0.4.3** · Update the service and CLI together. Run `flashboard test` on the draft against independent expected totals before promotion. Stop on exit 1 (mismatch) or 2 (missing evidence). Check the request ID in the query diagnostics for failures. Follow the 0.5.0 instructions above to enable server-side protection in 0.8.1.

**From 0.4.2** · This maintenance release updates package descriptions, examples and discovery links. Keep the same service configuration and review the [package guide](REGISTRY_INSTALL.md#packages-and-upgrades).

**From 0.4.0** · This patch updates package discovery and the MCP registry identity. Update the CLI and packages together with the matching service image. No metadata conversion is required for this patch. Historical studies keep their measured versions.

**From 0.3.3** · [Review and deploy analytics from Git](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

Keep connection mappings and preview sessions private. Review changes before applying. If a plan is stale, stop and request new review. Roll back the analytics release with its original versions before reverting the service and CLI. Keep the prior metadata backup.

**From 0.3.2** · [Use your own charts with governed metrics](https://flashboard.mintlify.app/embedding#use-your-own-chart-library)

Grant analytics on the dashboard and session only when the viewer may regroup the metric. Reject hidden filters. Move mandatory filters into signed tenant policy or the model. Remove analytics grants and custom queries before reverting to saved charts.

**From 0.3.1** · [Embed one chart in a React page](https://flashboard.mintlify.app/embedding#put-one-chart-in-a-react-page)

Use React 19 and the matching service and SDK. Add your app origin to the signed session. Test an unavailable chart and confirm zero data requests. Before reverting, replace single-chart components with the previous dashboard and remove the new theme tokens.

From 0.3.0, upgrade the browser controller as well as the service. If you copied `embed-events.mjs`, generate a new host in an empty directory and update the copy your app serves. Keep your existing login code and private configuration.

[Order actions](EMBEDDING.md#open-an-order-from-a-dashboard-row) require explicit grants. [Return links](EMBEDDING.md#return-to-the-same-view-after-closing-an-order) require a host store and a fresh session on restore. Enable these features only after checking the controller handshake. Disable the buttons and links before rolling back to 0.3.0.

Back up the service and upgrade the server, renderer and author tools together. Keep your original host until you have tested a second host against the new service.

## Capture a comparison before switching

Keep the previous image digest, connector profile, package versions and a consistent [metadata backup](METADATA_STORAGE.md). Pick an unchanged dataset and record a total and a tenant-specific exclusion. Repeat both after the upgrade using a fresh grant. Use a fixed snapshot for the comparison so new source rows cannot masquerade as a version regression.

## Before changing an existing service

Record the current image tag/digest, package lockfile and metadata directory. Back up metadata and retain the private connection-encryption and signing keys. Do not run setup again, regenerate keys, replace the volume or use `docker compose down -v`.

Stop authoring and the single service writer during the cutover. Metadata remains **26**, unchanged from 0.2.0; older formats are normalized through the shared parser, while unknown future formats are rejected. Once new-format state is written, an older binary must not open that directory. Keep a stopped original copy for rollback. Source reporting data stays in its database.

**Restoring a backup is different from upgrading a copy.** Load the original `CONNECTION_KEY` for recovery. In 0.8.1 the restored directory starts with saved service credentials disabled and previous viewer sessions cleared. [Follow the recovery checklist](DEPLOYMENT.md#restore-into-a-separate-directory) to rotate secrets and reauthorize the host before reopening traffic.

## 1. Pull the matching profile

In your existing deployment directory, update only the image tag in `compose.yaml`:

| Existing profile                                             | 0.8.1 image                                  |
| ------------------------------------------------------------ | -------------------------------------------- |
| Extracted PostgreSQL, SQLite and DuckDB                      | `ghcr.io/nexusfox88/flashboard:0.8.1`        |
| Native adapters, including SQL authoring on supported routes | `ghcr.io/nexusfox88/flashboard:0.8.1-native` |
| Extracted base plus Trino                                    | `ghcr.io/nexusfox88/flashboard:0.8.1-trino`  |

Preserve your profile, private `.env`, volume and connector options. Switching profiles is a separate migration because connection URI options and feature capabilities differ. SQL authoring now works on extracted PostgreSQL/psycopg2, SQLite/pysqlite and DuckDB. Other extracted routes and native SQL Server remain unsupported for SQL authoring.

```sh
docker compose pull flashboard
docker compose stop flashboard
```

**From 0.2.0 or 0.2.1** — no metadata-format migration is required. Keep the existing data directory and keys and start the new image with `docker compose up -d --no-build flashboard` after taking a backup.

**From a version older than 0.2.0:** for a generated deployment whose metadata lives at `/data`, create a separate upgraded copy on the same volume:

```sh
docker compose run --rm --no-deps flashboard node scripts/metadata.mjs inspect /data --verify-key
docker compose run --rm --no-deps flashboard node scripts/metadata.mjs upgrade /data /data/upgrade-0.8.1
```

The existing `CONNECTION_KEY` is inherited from private service configuration. The destination must not already exist. For a customized `DATA_DIR`, substitute that actual source path. Set `FLASHBOARD_DATA_DIR=/data/upgrade-0.8.1` in the deployment's private `.env`, keeping the original volume and keys, then restart:

```sh
docker compose up -d --no-build flashboard
```

Copy upgrade writes the validated current envelope in JSON form; SQLite operators can separately use the [documented SQLite migration](METADATA_STORAGE.md). If validation fails before new writes are accepted, stop the new service and restore the original image and metadata path together. After new writes, the original is stale. Restoring old authorization state also requires fresh signing keys without overlap and grant review; it cannot preserve later revocations.

## 2. Update your application's packages

Install only the packages your project uses, at matching versions:

```sh
npm install @flash_board/cli@0.8.2 @flash_board/client@0.8.1
# For direct React rendering:
npm install @flash_board/react@0.8.1
```

The packages pin their internal schema/client dependencies. Keep your application lockfile. Restart an already running MCP process after updating its CLI. Refresh the installed Skill through the same installation method you used originally. Existing generated hosts are not overwritten or migrated by `init`; generate a new host in a separate directory and review changes to the session adapter, renewal modules and OIDC logout handler before applying them to your authenticated application.

## 3. Send the version you edited

Since 0.2.0, dataset, semantic-view and dashboard PUT updates require a condition. Existing 0.2.0 integrations already using these conditions need no API change. Missing conditions return **428 PRECONDITION_REQUIRED**; stale conditions return **412 REVISION_CONFLICT**. There is no unconditional overwrite fallback.

Read the definition and retain its matching baseline **before** editing. For datasets/views, `history get KIND ID VERSION` returns the definition for the explicit version. A dashboard's returned `updatedAt` also acts as its editing baseline.

```sh
flashboard datasets update DATASET_ID edited-dataset.json --if-version 3
flashboard views update VIEW_ID edited-view.json --if-version 2
flashboard dashboard update DASHBOARD_ID edited-dashboard.json --if-version 7
```

The numbers above are examples: use the version you actually inspected. With the SDK, pass `{expectedVersion: version}` or, for a dashboard, `{expectedRevision: loaded.updatedAt}` as the options object. Raw HTTP uses `If-Match: "v7"`. On conflict, read the current definition and merge the intended change; fetching a new version just to resend stale JSON defeats the protection. See [asset versions](ASSET_AUDIT.md).

## 4. Verify before reopening authoring

- Generate a new host in an empty directory. Copy the matching browser controller into your app. Keep existing login and backend row filters. Sign `controlOrigin` with the application origin and `allowedOrigins` with the renderer origin. Never accept either from a viewer.
- Start with the legacy policy. Enable explicit permissions one role at a time. With a summary-only role, confirm that detail requests return 403. Change market and dates together and confirm the unrelated chart does not reload.
- To roll back, stop issuing new grants and remove the new toolbar. Stop writes and restore the pre-upgrade metadata, keys, matching service image and packages. Retire issued sessions before reopening access and verify a denied detail request again.

- Check `flashboard schema draftEmbed` and `flashboard schema chartQuery`. A reviewer needs the draft check scopes plus `embeds:write`. Keep publisher access separate.
- In a test workspace, issue a draft session, compare both periods, publish, renew the live iframe and verify the old preview is rejected. Roll back and verify a fresh session shows the original chart. Preview sessions are process-local and expire within five minutes.

- Run `doctor`, inspect `connectors` and test an existing registered dataset.
- Execute a saved chart with a real host-issued tenant session. Check an allowed row, an excluded tenant, filtering and CSV.
- Renew the iframe and confirm selections remain. With the updated OIDC integration, verify logout and permission removal invalidate the previously issued session.
- Try a deliberately stale edit: the first writer succeeds and the second receives 412 without changing the saved definition.
- Run `query diagnose query.json`; inspect `outcome`, SQL availability and `requestId`. Keep the diagnostic in the author channel, never in viewer responses.

Run only one service instance against the upgraded metadata. See [limitations](PRODUCT_READINESS.md), [query diagnostics](QUERY_RUNTIME.md) and [release downloads](RELEASING.md#download-flashboard).
