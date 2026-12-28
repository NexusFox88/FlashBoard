# Review and restore an earlier definition

A previous definition can restore a deleted chart. It cannot restore yesterday’s orders. Check the definition diff first, then run the old calculation against the data you have today. If a metric and several charts changed together, use [release rollback](RELEASE_WORKFLOW.md) to keep them consistent.

Use history when an edit changed a metric or dashboard and you need to inspect or restore the earlier definition. It keeps the existing asset ID and applies the selected definition through the ordinary update checks. It does not restore source data or rewind related assets.

## Inspect the change

For example, after a semantic view changes from version 1 to version 2:

```sh
flashboard history list semanticView VIEW_ID
flashboard history get semanticView VIEW_ID 1
flashboard history diff semanticView VIEW_ID 1 2
flashboard views usage VIEW_ID
flashboard asset semanticView VIEW_ID
```

Review the selected definition, its difference from the current version, and the current dependents. Differences are RFC 6902 `add`, `remove` and `replace` operations. They are review output; no endpoint accepts them as executable patches.

If the observed current version is 2 and restoring version 1 is the intended change, save `restore.json`:

```json
{ "expectedVersion": 2 }
```

```sh
flashboard history restore semanticView VIEW_ID 1 restore.json
flashboard asset semanticView VIEW_ID
```

A successful changed definition becomes **version 3**, retaining its ID. The counter does not rewind to 1. Re-run the affected queries against known source values, then obtain a fresh embed session from the host backend. Dataset/view changes invalidate dependent dashboard sessions; a dashboard restore also issues a new dashboard revision. A no-op dataset/view restore can leave its version unchanged.

`expectedVersion` is mandatory. On `REVISION_CONFLICT`, inspect the newer edit and compare again before deciding what to restore. Do not substitute the new version and automatically retry the old operation. Current dependency validation, source access, field compatibility and permissions still apply. An incompatible old definition is rejected without changing the current asset.

The same commands accept `dataset` and `dashboard`. Deleted assets cannot be resurrected through this operation. Restore dependent assets separately, in a compatible order, if that is part of the intended repair; this is not a multi-asset release transaction.

## Restore SQL with fresh validation context

A SQL dataset can require author validation values and identity parameters. Supply them privately in the options file:

```json
{
  "expectedVersion": 4,
  "validation": {
    "identity": { "tenant": "your-author-test-tenant" },
    "values": {}
  }
}
```

Historical driver field descriptors are discarded and re-described against the current source. Temporary validation identities are not stored in history and never authorize an embedded viewer. If the old SQL references a removed table/column or would break a current dependent, restore fails and retains the current definition.

## API, SDK and MCP

| Operation              | HTTP read endpoint                           | SDK                                 |
| ---------------------- | -------------------------------------------- | ----------------------------------- |
| List retained versions | `GET /api/assets/:kind/:id/history`          | `listAssetHistory(kind,id)`         |
| Read a definition      | `GET /api/assets/:kind/:id/history/:version` | `getAssetSnapshot(kind,id,version)` |
| Review differences     | `GET /api/assets/:kind/:id/diff?from=1&to=2` | `diffAssetVersions(kind,id,1,2)`    |

`restoreAssetVersion(kind,id,version,{expectedVersion,validation?})` reads the snapshot, removes generated fields and calls the normal resource `PUT` endpoint with `If-Match: "vN"`. There is no privileged restore endpoint. The CLI uses this same operation; the options file also accepts stdin as `-`. Discover its shape through `schema assetRestore`.

MCP tools are `flashboard_asset_history`, `flashboard_asset_snapshot`, `flashboard_asset_diff` and `flashboard_asset_restore`. Restore takes `{kind,id,version,options:{expectedVersion,validation?}}` and returns the updated asset. A timeout may occur after a successful write; inspect the current asset before retrying.

## Who can read history?

Dataset/view history requires `datasets:read`. Full dashboard history requires both `datasets:read` and `dashboards:read`. Restore additionally requires the scopes of the normal update, including SQL execution when applicable. Embedded viewers cannot read or restore author definitions.

A service credential must permit **the current asset's connections and the selected historical version's connections**. After a dataset moves to a new connection, a credential for only the old connection loses access. A new-connection-only credential can inspect the current definition but cannot read earlier definitions on the old connection. Current dependent views follow the dataset's current connection even when their own definition version did not change. Lists omit inaccessible historical versions. Retained deletion records require their retained connection scope; if that record has been evicted, scoped history access is denied.

Historical definitions can contain authored SQL and private fixed conditions. Keep them within the authoring boundary. Connection credentials, token hashes, query results and temporary validation values are not captured. Audit events remain value-free as described in [asset audit](ASSET_AUDIT.md).

## Retention and recovery limits

The history journal retains at most **20 snapshots per asset, 1,000 snapshots per installation, and 4 MiB of serialized snapshots**. Old or oversized entries are omitted as whole entries. The current live definition remains readable even if its snapshot was not retained. `historyTruncated` reports gaps in visible version history, including gaps caused by permission filtering or pre-history imports. Missing/inaccessible old versions return `VERSION_NOT_RETAINED`. A diff over 2,000 operations or 1 MiB returns `DIFF_TOO_LARGE`; inspect the individual permitted definitions instead.

`capturedAt` is capture time, not a reconstructed creation time. An imported asset's prior definition is first captured when it changes; edits made before history existed cannot be reconstructed. Use metadata backups and version-controlled model files for long-term recovery.

Definitions, revisions and mutation audit events commit together on JSON and SQLite storage. Metadata format 24 introduces history; earlier formats cannot contain a history field. History is included in metadata backups and copy migration. Restore records an ordinary update audit event with the resulting version. For coordinated publication and rollback across a dependency component, use the separate [release workflow](RELEASE_WORKFLOW.md).

Implementation reuses [fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch) 3.1.2 for read-only comparison and the existing metadata transaction/update paths for restoration. Its MIT notice ships with the server; no patch interpreter or new persistence service is introduced.

`tests/asset-history.test.ts` exercises real SQLite sources with both storage backends, connection-scope changes, SQL identity/field validation, SDK/CLI restore, concurrent conflicts, session invalidation, restart and a trigger-induced commit failure. `tests/mcp.test.mjs` exercises restore over the real MCP stdio transport. These are scoped verification evidence, not a claim of production HA or complete release management.
