# Recover at the failing stage

Run the installed Skill runner from the application directory. Use `config-status` to check presence locally. It returns only two booleans, even if the CLI is missing. Never open a private file, display environment variables, inspect full logs or ask the user for secrets. Use help to confirm exact arguments.

| Failure                              | Next action                                                                                                                                                                                   | Preserve                               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Skill not discovered                 | Confirm the installer targeted the agent and project being used; reload that agent session. Read SKILL.md from the installed directory if needed.                                             | Existing app and service               |
| CLI_NOT_INSTALLED                    | Check the project root and the approved CLI dependency in package.json. Resume after [installation](https://flashboard.mintlify.app/installation) with version and doctor.                    | Existing project lockfile              |
| CONFIG_ERROR                         | Have the operator confirm the selected file exists, is readable and belongs to the intended project. Retry config-status.                                                                     | Original configuration                 |
| Missing service credential           | When serviceCredential is false, ask the operator to configure the approved credential privately. Never substitute another identity.                                                          | Instance keys and metadata             |
| doctor fails                         | Use the failing stage, request ID and cause code. If an operator confirms startup is in progress, retry at most three times.                                                                  | Existing deployment                    |
| Port already in use                  | Confirm the intended service origin with the operator. Leave unrelated services alone.                                                                                                        | Other local applications               |
| Source connection fails              | Check service-side network reachability, read-only grants, connector scheme and installed connectors inventory. Source localhost refers to the container. File databases need service mounts. | Source data and credentials            |
| CONNECTION_SETUP_INCOMPLETE          | Read details.connectionId and details.resume. Run connections test ID or catalog ID after correcting the cause; the connection is already saved.                                              | Connection ID                          |
| Request timeout after a write        | List saved connections/datasets/dashboards and inspect IDs/revisions before retrying. A client timeout does not prove that the write was cancelled.                                           | Saved resources; names are not unique  |
| Schema or query rejected             | Read schema for the relevant object, fix the reported path, preflight and run a bounded real query. Do not silently change the requested metric or tenant policy.                             | Business meaning and access policy     |
| iframe blank or denied               | Check browser-visible renderer origin, PUBLIC_APP_URL, FLASHBOARD_IFRAME_ORIGIN and the parent's EMBED_PARENT_ORIGINS allowance. localhost and 127.0.0.1 are different origins.               | Exact origin checks                    |
| Session invalid after dashboard edit | Have the authenticated backend issue a new scoped session if access remains permitted.                                                                                                        | Row restrictions and verified identity |

Keep diagnosis read-only. Preserve instance keys, metadata, access rules and service configuration. Report only the request ID and safe cause code when operator investigation is required.

If a prerequisite remains unavailable, provide the completed resource IDs, the safe error code, the missing input and the exact next command. Distinguish a working sample from a verified connection to the user's data.

## Restore an earlier definition

Use only if the installed CLI/service expose `schema assetRestore`. For an authorized restore, inspect `history list KIND ID`, `history get KIND ID VERSION`, its diff against the current version, and current dependents. KIND is dataset, semanticView or dashboard. Run `history restore KIND ID VERSION options.json` with the observed expectedVersion; SQL datasets can require fresh private author validation context. Restoration uses normal update checks and can invalidate sessions. Re-query known values and have the host issue fresh sessions afterward.

On REVISION_CONFLICT, reconcile the newer edit before retrying. On VERSION_NOT_RETAINED, use an available version-controlled definition or backup; do not invent history. History is bounded, may contain private SQL/conditions, and does not restore source rows, deleted assets or dependencies. MCP equivalents are flashboard_asset_history, flashboard_asset_snapshot, flashboard_asset_diff and flashboard_asset_restore; restore takes `{kind,id,version,options:{expectedVersion,validation?}}`.

## Coordinated publication

If live schemas include releaseDraft/releaseOptions/draftPreview, use a draft for interdependent edits. Read current definitions and versions; assemble `{name,assets:[{kind,id,expectedVersion,definition}]}`. New IDs use expectedVersion 0. Create once, check dependencies/diffs, preview a bounded query against known values, then publish with the observed draft version. Fresh SQL validation context is keyed by dataset ID in operation options, never persisted in the draft. Host sessions must renew after publication.

`drafts update ID file EXPECTED_DRAFT_VERSION` explicitly rebases an unpublished draft; inspect newer edits first. `releases rollback ID options.json` uses the observed release version and restores its captured component atomically, removing assets it created. It rejects intervening edits or new dependents, and does not restore database rows/credentials. A timeout may follow a successful commit: read draft.releaseId or release.rollbackId before retrying. Draft-only agents need releases:write plus model/dashboard reads; previews also need releases:read and queries:execute. Publication requires separate releases:publish. Omit legacy direct-write scopes to prevent bypassing the draft workflow.

## Queued, failed or cancelled queries

Capture `execution.requestId` or `error.requestId`, then use `runs get REQUEST_ID` (MCP `flashboard_run_get`). Use `runs list` to discover active owned requests and `runs cancel REQUEST_ID` only when cancellation is intended. Do not retry 429 in a loop, expose private SQL, or claim a remote query stopped merely because the caller timed out. Respect Retry-After; cancellation releases capacity after adapter cleanup. Embed quotaKey comes from stable trusted host membership, never browser input or a fresh per-request ID. See [runtime diagnostics](../../../docs/QUERY_RUNTIME.md).

## Diagnose SQL and version conflicts

On source builds after 0.7.0, use `query trace REQUEST_ID` for a recent explained chart with an authorized backend credential. Compare the saved formula, release and execution timings. A reference can expire after restart or eviction. Only report an exact replay when the original session reruns the same selection and returns `exact`. Avoid retrying revoked credentials.

Use `query diagnose query.json` for a real bounded author query. Inspect `outcome`, `requestId`, captured SQL availability, parameter types and safe driver codes. Keep reports in the private author channel; never send them to iframe viewers. `428 PRECONDITION_REQUIRED` means the editing baseline is missing. `412 REVISION_CONFLICT` means someone changed the asset: reload the current definition, compare your intended change and merge it explicitly. Never silently substitute the latest version for an old full definition.

If the live schema lists `draftEmbed`, review the actual iframe before publication with `drafts embed ID review.json NEW_FILE` or `flashboard_draft_embed` using `{id,input,file}`. Supply expectedVersion, dashboardId, fresh validation context when required and a separate trusted host policy. Keep the private bearer file out of prompts and source control. Verify the unpublished version, tenant filters and CSV alongside the live frame. Renew only through draft issuance. If the draft changes or access ends, recheck before requesting another preview. Never switch to a live session automatically.
