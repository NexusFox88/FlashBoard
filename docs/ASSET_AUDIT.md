# Asset versions and audit records

Two authors open the same dashboard. One fixes the currency unit while the other changes the title. Submit the title against the revision you read. If the service rejects it, fetch the new definition, preserve the unit fix, then review the combined diff. Automatically retrying with the newest revision defeats this protection.

## Update the version you inspected

Datasets, semantic views and dashboards have stable IDs and independent positive numeric versions. Read the current version before editing:

```bash
flashboard asset dataset DATASET_ID
flashboard datasets update DATASET_ID dataset.json --if-version 2
flashboard asset dashboard DASHBOARD_ID
flashboard dashboard update DASHBOARD_ID dashboard.json --if-version 3
```

`GET /api/assets/dataset/:id` and `GET /api/assets/dashboard/:id` return `{kind,id,version,updatedAt?,deleted}` and an ETag such as `"v2"`. Pass that exact quoted ETag in `If-Match` when updating. The SDK exposes `getAssetRevision(kind,id)` and the `expectedVersion` option on `updateDataset`/`updateDashboard`.

If another writer changed the asset, the server returns `412 REVISION_CONFLICT`. Reload and merge the intended change; do not automatically retry an unconditional update. Version checks run again inside the metadata transaction. Existing dashboard `expectedRevision`/`--if-revision` timestamp conditions remain supported. Choose either a numeric version or a timestamp condition, never both. In 0.8.1, PUT updates to datasets, semantic views and dashboards **require** a condition. Missing conditions return `428 PRECONDITION_REQUIRED` before external validation or writes; stale versions return `412 REVISION_CONFLICT`. There is no force/unconditional fallback.

Imported assets without a revision record begin at version 1; their historical update time is unknown and omitted. Actual changes advance the version, including dashboard changes caused by dataset or connection updates and embed revocation. Deletion leaves a tombstone. Source-scoped agents can inspect only live assets on their permitted connections; tombstones are available to the bootstrap administrator. Bounded historical definitions and conditional restoration are available through the separate [asset history workflow](ASSET_HISTORY.md). Coordinated draft/preview/publish and component rollback are described in the [release workflow](RELEASE_WORKFLOW.md).

## Inspect audit records

The bootstrap administrator can read the audit journal:

```bash
flashboard audit
flashboard audit 100
```

The argument is the last sequence already consumed. `GET /api/audit?after=100&limit=100` and SDK `listAudit(after,limit)` expose the same operation. Limits range from 1 to 200. Save `nextCursor` to continue; do not treat timestamps as cursors. Service and embed credentials cannot read this installation-wide journal.

Events contain a server-generated request ID, sequence, timestamp, actor kind, recognized operation, outcome and, when available, generated resource IDs/versions. Responses include `X-Request-Id` for correlation. The actor is the bootstrap administrator, service credential ID, embedded dashboard ID, or unknown for an unverified identity. Embedded dashboard identity is not an individual customer/user audit identity; the host must retain that association in its own logs.

Recorded operations include connection/dataset/dashboard changes, service credential issuance/revocation, embed issuance/revocation, query execution and denied access. No raw authorization header, connection string, token/hash, SQL, filter value, object name, error text or result row is stored in an audit event. Arbitrary historical non-UUID resource IDs are omitted from event targets to avoid echoing untrusted identifiers.

Resource changes, numeric revision updates and their success event commit together. A failed write cannot leave a success event. Queries record `started` before execution and `success` or `failure` before returning results/errors; failure to persist audit state prevents results from being returned. A process crash can leave a started query without a terminal event. Denied access is recorded as a failure without trusting a caller-provided actor or request ID.

## Retention and operational limits

The local journal retains the latest **1,000 events** and keeps a monotonically increasing sequence. Pagination returns `oldestSequence`, `historyTruncated`, and `retentionLimit`; a cursor that predates retained events explicitly reports a gap. Export records often enough for your workload if a longer trail is needed. This is a bounded local operational journal, not a tamper-proof, externally archived compliance log. Rate limits, durable external forwarding and longer retention are not completed by this increment.

The journal and revision records are included in metadata backups, copy migration and key rotation. Restoring a backup restores its journal and sequence; downstream collectors must distinguish restored installations/generations. Historical supported formats migrate through the shared metadata loader; see [the current format and migration boundary](ARCHITECTURE.md#verification-and-remaining-gaps). Version 4 introduced the audit/revision records. Version-3 files cannot smuggle audit/revision extensions. Both JSON and SQLite backends are supported; the SQLite backend reuses SQLite transactions through better-sqlite3. New request IDs use Node crypto and asynchronous identity tracking reuses AsyncLocalStorage. No new persistence or cryptography engine was written.

## Evidence

`tests/asset-audit.test.ts` covers both backends, concurrent dataset updates, numeric dashboard conditions, real SQLite queries with embed restrictions, actor and request correlation, secret omission, paging/retention gaps, restart, deletion tombstones, and a database-triggered commit failure proving asset/audit atomicity. Existing conditional dashboard and migration tests also run. This does not certify full revision history, HA or the entire analytics plan.

## Preserve the editing baseline

Read the definition and its version **before editing**, retain that version with the draft, and submit it unchanged. Do not fetch a fresh version just before saving an old full definition: that hides the conflict you are trying to detect. Dataset/view authors can use the versioned asset-history entry to read a definition and its matching version in one response (`getAssetSnapshot`); dashboard authors can use the definition's own `updatedAt`. If reading separate definition/version endpoints, verify that the version did not change across those reads.

The playground retains the loaded dashboard's `updatedAt`; a stale save leaves the unsaved JSON in the editor and reports the conflict. SDK calls never fetch or substitute a version automatically. CLI update commands require `--if-version` (dashboards also accept `--if-revision`); MCP update tools already require the observed version. Draft publication and restoration keep their existing version checks. This increment applies to analytical asset replacement, not new resource creation, connection credential maintenance or the existing deletion operations.
