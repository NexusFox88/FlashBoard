# Upgrade to FlashBoard 0.2.2

0.2.2 adds [comparison drill](DRILLDOWN.md#compare-the-rows-behind-two-periods) and [short-lived draft iframe sessions](RELEASE_WORKFLOW.md#review-the-draft-in-your-app). Upgrade the service, renderer and author tools together. New installations can start with [your first dashboard](FIRST_DASHBOARD.md).

## Before changing an existing service

Record the current image tag/digest, package lockfile and metadata directory. Back up metadata and retain the private connection-encryption and signing keys. Do not run setup again, regenerate keys, replace the volume or use `docker compose down -v`.

Stop authoring and the single service writer during the cutover. Metadata remains **26**, unchanged from 0.2.0; older formats are normalized through the shared parser, while unknown future formats are rejected. Once new-format state is written, an older binary must not open that directory. Keep a stopped original copy for rollback. Source reporting data stays in its database.

## 1. Pull the matching profile

In your existing deployment directory, update only the image tag in `compose.yaml`:

| Existing profile                                             | 0.2.2 image                                  |
| ------------------------------------------------------------ | -------------------------------------------- |
| Extracted PostgreSQL, SQLite and DuckDB                      | `ghcr.io/nexusfox88/flashboard:0.2.2`        |
| Native adapters, including SQL authoring on supported routes | `ghcr.io/nexusfox88/flashboard:0.2.2-native` |
| Extracted base plus Trino                                    | `ghcr.io/nexusfox88/flashboard:0.2.2-trino`  |

Preserve your profile, private `.env`, volume and connector options. Switching profiles is a separate migration because connection URI options and feature capabilities differ. SQL authoring now works on extracted PostgreSQL/psycopg2, SQLite/pysqlite and DuckDB. Other extracted routes and native SQL Server remain unsupported for SQL authoring.

```sh
docker compose pull flashboard
docker compose stop flashboard
```

**From 0.2.0 or 0.2.1** — no metadata-format migration is required. Keep the existing data directory and keys and start the new image with `docker compose up -d --no-build flashboard` after taking a backup.

**From a version older than 0.2.0:** for a generated deployment whose metadata lives at `/data`, create a separate upgraded copy on the same volume:

```sh
docker compose run --rm --no-deps flashboard node scripts/metadata.mjs inspect /data --verify-key
docker compose run --rm --no-deps flashboard node scripts/metadata.mjs upgrade /data /data/upgrade-0.2.2
```

The existing `CONNECTION_KEY` is inherited from private service configuration. The destination must not already exist. For a customized `DATA_DIR`, substitute that actual source path. Set `FLASHBOARD_DATA_DIR=/data/upgrade-0.2.2` in the deployment's private `.env`, keeping the original volume and keys, then restart:

```sh
docker compose up -d --no-build flashboard
```

Copy upgrade writes the validated current envelope in JSON form; SQLite operators can separately use the [documented SQLite migration](METADATA_STORAGE.md). If validation fails before new writes are accepted, stop the new service and restore the original image and metadata path together. After new writes, the original is stale. Restoring old authorization state also requires fresh signing keys without overlap and grant review; it cannot preserve later revocations.

## 2. Update your application's packages

Install only the packages your project uses, at matching versions:

```sh
npm install @flash_board/cli@0.2.2 @flash_board/client@0.2.2
# For direct React rendering:
npm install @flash_board/react@0.2.2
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

- Check `flashboard schema draftEmbed` and `flashboard schema chartQuery`. A reviewer needs the draft check scopes plus `embeds:write`. Keep publisher access separate.
- In a test workspace, issue a draft session, compare both periods, publish, renew the live iframe and verify the old preview is rejected. Roll back and verify a fresh session shows the original chart. Preview sessions are process-local and expire within five minutes.

- Run `doctor`, inspect `connectors` and test an existing registered dataset.
- Execute a saved chart with a real host-issued tenant session. Check an allowed row, an excluded tenant, filtering and CSV.
- Renew the iframe and confirm selections remain. With the updated OIDC integration, verify logout and permission removal invalidate the previously issued session.
- Try a deliberately stale edit: the first writer succeeds and the second receives 412 without changing the saved definition.
- Run `query diagnose query.json`; inspect `outcome`, SQL availability and `requestId`. Keep the diagnostic in the author channel, never in viewer responses.

The release remains single-instance and a developer preview. See [limitations](PRODUCT_READINESS.md), [query diagnostics](QUERY_RUNTIME.md) and [release downloads](RELEASING.md#download-the-public-preview).
