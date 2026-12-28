# Publish an analytics change without exposing unfinished models

Use a release draft when a dataset, metric model and dashboard must change together. Customers continue querying the current definitions while your agent edits and previews the draft. Publishing swaps the validated dependency component in one metadata transaction. Rollback restores that component together and invalidates its old embed sessions.

Available in 0.8.1. It releases analytics definitions inside your running service; it does not publish npm packages or deploy your application.

**Already managing analytics in Git?** Start with [the CLI project workflow](reference/CLI.md#review-analytics-in-git), then [preview and promote the reviewed change](#preview-and-promote-a-git-change). The steps below cover direct draft management for applications that own their release UI.

## Decide what should move together

Changing a chart title can use a [revision-checked update](ASSET_AUDIT.md). Changing gross revenue to net revenue affects the metric, its labels, dependencies and business tests. Put those changes into one draft. Check a refunded order in private preview and verify that the published dashboard still shows gross revenue. After publishing, rollback should restore the definition even if new orders have since arrived.

## 1. Build a draft from the versions you inspected

Read the current definitions and numeric versions first:

```sh
flashboard datasets list
flashboard views get VIEW_ID
flashboard dashboard get DASHBOARD_ID
flashboard asset dataset DATASET_ID
flashboard asset semanticView VIEW_ID
flashboard asset dashboard DASHBOARD_ID
flashboard schema releaseDraft
```

Save a JSON document with `name` and an `assets` array. Each entry has `kind` (`dataset`, `semanticView`, or `dashboard`), `id`, `expectedVersion`, and `definition`. Definitions use the existing dataset/view/dashboard input schemas, without generated IDs, timestamps or driver field descriptors inside `definition`.

For example, a dashboard-title change from observed version 3:

```json
{
  "name": "Rename customer analytics",
  "assets": [
    {
      "kind": "dashboard",
      "id": "DASHBOARD_ID",
      "expectedVersion": 3,
      "definition": {
        "title": "Customer analytics",
        "charts": [
          {
            "id": "revenue",
            "title": "Revenue",
            "type": "metric",
            "query": {
              "datasetId": "DATASET_ID",
              "semantic": { "viewId": "VIEW_ID", "metrics": ["revenue"] }
            }
          }
        ]
      }
    }
  ]
}
```

Use the real IDs, version and complete existing dashboard definition, preserving its filters, charts and embedding behavior. This example shows the document shape, not a command to replace an unrelated dashboard. For a coordinated field migration, include the updated dataset, every affected view, and changed dashboards in the same `assets` array. Their references use the same stable IDs. SQL output type changes require affected models/dashboards to be explicitly included, so acceptance is visible in the submitted change set.

For a new asset, generate its ID once (for example with `crypto.randomUUID()`), use `expectedVersion: 0`, and reference that ID elsewhere in the same draft. The service reserves no live asset until publication. Previously deleted IDs cannot be reused to create an unrelated asset.

```sh
flashboard drafts create release.json
flashboard drafts get DRAFT_ID
```

Draft creation captures baseline versions for the connected dependency component: referenced datasets/models, relationships and affected dashboards. It also pins source connection credentials internally. It does not execute SQL or change live assets. A draft has its own numeric `version`, initially 1.

## 2. Check dependencies and inspect the difference

Save `release-options.json` with the draft version you just read:

```json
{ "expectedVersion": 1 }
```

```sh
flashboard drafts check DRAFT_ID release-options.json
```

The service checks source catalogs, describes SQL outputs, validates the entire candidate graph, and checks affected charts against their adapters. The response includes `valid`, `draftVersion`, and per-asset RFC 6902 differences, with `published: false`. A successful check does not certify business correctness, source immutability or a production deployment; run bounded preview queries against known values next.

SQL datasets in the component require fresh validation context when they declare parameters. Keep it in a private options file, keyed by dataset ID:

```json
{
  "expectedVersion": 1,
  "validation": {
    "SQL_DATASET_ID": {
      "identity": { "tenant": "your-author-test-tenant" },
      "values": { "minimum": 0 }
    }
  }
}
```

Supply context for unchanged SQL dependencies too: publication verifies the complete component. Do not put validation values in `release.json`; the draft schema rejects them. Temporary validation context is not stored in drafts, release manifests or audit values.

## 3. Preview unpublished query results

Create `preview.json` by adding a structured `query` to the same options. Queries must use a dataset in the draft component. Named metrics resolve against the draft's candidate definitions:

```json
{
  "expectedVersion": 1,
  "query": {
    "datasetId": "DATASET_ID",
    "semantic": { "viewId": "VIEW_ID", "metrics": ["revenue"] },
    "limit": 10
  }
}
```

```sh
flashboard drafts preview DRAFT_ID preview.json
```

Inspect `result.rows` and compare with an independent source calculation. The response is marked `mode: "author-preview"` and `published: false`. SQL query `identity` and user `parameters` belong inside `query`; source-describe `validation` belongs alongside it. Both are author simulation, never viewer authorization.

Preview reuses the live read-only query executor, binding, result/time budgets, grain enforcement and query audit. It operates on a detached candidate graph; a live embed still sees the current graph. This endpoint returns query results to an authorized author, not a public draft iframe or a bearer link for customers.

### Review the draft in your app

**New in 0.2.2.** Check `flashboard schema draftEmbed` on matching server and CLI builds. Use this step when a number checks out but you still need to see the layout, filters, drill paths and CSV as a particular tenant before publication.

Choose a dashboard in the draft component, including one created only in this draft. Save `review.json` on the trusted backend. Replace the example tenant field and value with a policy derived from the authenticated reviewer. For an iframe, `allowedOrigins` contains the exact origin of the FlashBoard renderer making API requests.

```json
{
  "expectedVersion": 1,
  "dashboardId": "DASHBOARD_ID",
  "policy": {
    "allowedOrigins": ["https://analytics.example.com"],
    "expiresIn": 180,
    "rowFilters": [{ "field": "tenant", "op": "eq", "value": "alpha" }]
  }
}
```

For SQL datasets add the same top-level `validation` used for dependency checks. Separately supply `policy.identity` keyed by SQL dataset ID for the signed viewer identity. Validation samples never become viewer permissions.

```sh
flashboard drafts embed DRAFT_ID review.json private-review-session.json
```

Use a new private file outside your repository. It contains a bearer URL. Keep it out of prompts, logs and public links. For an authenticated review page, call the SDK on the backend instead and return only the URL to the authorized reviewer.

```ts
// Backend. Build reviewOptions from the verified login and the draft version.
const session = await client.createDraftEmbed(draftId, reviewOptions);
res.setHeader("Cache-Control", "no-store");
res.json({ url: session.url });
```

```js
// Review page. Use a separate frame so the live dashboard stays visible.
const response = await fetch("/internal/dashboard-review", { method: "POST" });
if (!response.ok) throw new Error("Review session unavailable");
document.querySelector("#draft-frame").src = (await response.json()).url;
```

Look for **Draft preview · v1 · Unpublished** and the proposed title. Apply a filter, inspect the results and download CSV. Verify the tenant boundary and confirm the live iframe still shows its published definition. The preview reads real data and freezes only the candidate definitions.

Request a new draft session to renew. Sessions last at most five minutes and end on server restart. Draft edits, deletion, publication, changes to pinned assets or connections, and issuer revocation invalidate subsequent requests. Recheck the draft before retrying. A stale preview never falls back to live content. To end access early, revoke its `sessionId` using the dashboard session revocation API. The service keeps at most 100 preview sessions and 16 MiB of candidate definitions in process.

## 4. Publish, then renew the embed

```sh
flashboard drafts publish DRAFT_ID release-options.json
flashboard releases get RELEASE_ID
```

Publishing repeats validation rather than trusting a previous check. It verifies asset/dependency versions and connection pins, then atomically saves the component, monotonic asset revisions, definition history, an immutable before/after manifest, and the publication audit event. The draft becomes `published` and cannot be edited. Its own version also advances.

Existing sessions for every dashboard in the component become invalid. Have the application's authenticated backend issue a fresh session using its current tenant policy, then verify the iframe/React charts, filters and export. Never reuse an author simulation identity as the customer's authorization. Your database tables and the application's identity system are not changed by publication.

A request timeout can occur after a commit. Read the draft's `releaseId` and the release record before retrying; a published draft cannot be published twice.

## 5. Roll back the whole release

Inspect the release and its current numeric version (initially 1). Save that version and any fresh SQL validation context in a private rollback options file:

```sh
flashboard releases get RELEASE_ID
flashboard releases rollback RELEASE_ID rollback-options.json
```

Rollback verifies that captured assets still match the published definitions and versions, rejects newly added dependents, rechecks sources and the candidate dependency graph, and restores the entire captured component in one transaction. Assets created by that release are removed; existing assets recover their earlier definitions. Asset versions continue forward. Old sessions are invalidated again; refresh them through the host and verify the recovered result.

The operation returns a new release with `operation: "rollback"` and `rollbackOf`. The original record becomes `rolledBack`, records `rollbackId`, and advances its record version. A rollback can itself be rolled back to reapply its captured component, provided no intervening edit or dependency change conflicts. No source rows, database DDL, connection credentials, external files or application deployment are restored.

Later edits are never silently overwritten. `REVISION_CONFLICT` requires reviewing and reconciling those edits; `RELEASE_DEPENDENCY_CHANGED` means new dependents must be migrated before rollback. Do not bypass either check by manually rewriting metadata.

## Draft editing and concurrent changes

`drafts update DRAFT_ID release.json EXPECTED_DRAFT_VERSION` explicitly edits/rebases an unpublished draft. Refresh the changed assets' `expectedVersion` values only after inspecting their newer definitions; the service captures a new dependency baseline. `drafts delete DRAFT_ID EXPECTED_DRAFT_VERSION` removes the draft record without deleting live assets or release records, including a published draft's retained release.

`RELEASE_GRAPH_CHANGED` means the asset/connection graph changed while asynchronous source validation or preview was running. Retry only after inspecting current state. The in-flight check conservatively detects unrelated live graph changes as well; it ignores audit traffic and other unchanged draft records. Persisted dependency pins are limited to the connected release component.

## Author and publisher permissions

| Operation                 | Required service scopes                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| Read drafts/releases      | `releases:read`, `datasets:read`, `dashboards:read`                                    |
| Create/edit/delete drafts | `releases:write`, `datasets:read`, `dashboards:read`                                   |
| Check/preview drafts      | `releases:read`, `datasets:read`, `dashboards:read`, `queries:execute`                 |
| Issue draft iframe        | `releases:read`, `datasets:read`, `dashboards:read`, `queries:execute`, `embeds:write` |
| Publish/rollback          | `releases:publish`, `datasets:read`, `dashboards:read`, `queries:execute`              |

Every operation also enforces current and captured source connection scope across the component. Revocation during validation prevents commit. Embedded viewer credentials cannot use these routes. To give an agent draft-only editing, omit `datasets:write`, `dashboards:write` and `releases:publish`; legacy direct update APIs remain available only when their existing write scopes are separately granted. SQL execution permissions here apply to persisted release candidates, not unrestricted access to the separate SQL authoring endpoints.

Release records contain author definitions, including SQL and private model conditions. Keep them within backend/author tooling. They contain no connection secret or temporary validation identity. Audit events include the acting credential, request ID, changed asset versions and release target without definition values.

## Interfaces and bounds

HTTP uses `/api/drafts` and `/api/releases`. Draft create/list are POST/GET; individual drafts support GET, PUT with quoted numeric `If-Match`, and DELETE with `{expectedVersion}`. Draft `check`, `preview`, `embed`, and `publish`, and release `rollback`, are POST subroutes. SDK equivalents are `createDraft`, `getDraft`, `listDrafts`, `updateDraft`, `deleteDraft`, `checkDraft`, `previewDraft`, `createDraftEmbed`, `publishDraft`, `getRelease`, `listReleases`, and `rollbackRelease`. Live schemas are `releaseDraft`, `releaseOptions`, `draftPreview` and `draftEmbed`.

MCP exposes `flashboard_draft_create`, `_get`, `_update`, `_delete`, `_check`, `_preview`, `flashboard_draft_embed` (takes `{id,input,file}`), `_publish`, plus `flashboard_drafts_list`, `flashboard_releases_list`, `flashboard_release_get` and `flashboard_release_rollback`. Check/preview/publish/rollback take `{id,input}`; edit takes `{id,input,expectedVersion}`. They call the same SDK and never implement an independent publisher.

A draft contains at most 50 explicit changes, with at most 100 assets in its complete component. The installation retains at most 100 draft records, 100 release records and 16 MiB of their serialized content. No release is silently evicted: storage exhaustion rejects the write. Remove unused draft records or plan a verified backup/archive migration before the release journal fills. Large check diffs are rejected; inspecting a full record can also exceed MCP's response budget. Use smaller components or direct authenticated SDK access for large author records.

This implementation reuses Zod schemas, the existing graph/query validators, metadata transactions, numeric revision/history/audit machinery, and fast-json-patch. It introduces no daemon, queue, SQL parser or independent storage system. Metadata format 25 stores the release records; earlier formats cannot carry them or the new release scopes/audit actions.

## Preview and promote a Git change

Suppose your application shows total sales of 150. You're changing the SQL and the metric so the same page shows the largest adjusted sale, 240. Open the draft beside the current dashboard. Check that the new number appears only in the draft. A reviewer can then approve one exact set of files and a publisher can deploy it or recover the previous definitions.

Install the 0.8.1 CLI alongside the matching service and client. Run `flashboard help` and confirm the three top-level commands `preview`, `apply` and `rollback` are listed.

### Try a metric change with two dashboards

[Watch the review and download the runnable example](https://nexusfox88.github.io/FlashBoard/analytics-as-code/). Install its dependencies with `npm ci` and `npx playwright install chromium`. Run `npm test` to replay the edit or `npm run codex` with a signed-in Codex CLI to generate the patch from synthetic definitions. Both runs require Git, Node.js 22.20+ and Docker Compose.

The shared Revenue metric switches from gross to net. The read-only plan lists Executive and Customer even though neither dashboard file changed. Check Acme’s live and private iframes against four orders and $300 in refunds. Expect $4,000 live and $3,700 in the draft.

Change a file after review and expect `PROJECT_CHANGED`. Restore it and edit a dependent chart remotely to get `REMOTE_CHANGED`. Neither attempt creates a release. Pull the new baseline into a clean directory, preserve the chart edit, repeat the plan and compare both previews before requesting fresh approval. Publishing once gives $3,700 on both dashboards. Reapplying returns `unchanged`. Rollback restores $4,000 on new sessions and leaves the refunds intact.

The fixture simulates approval using fixed expectations. In a real application, require independent approval of the exact digest and restrict the publishing credential to the protected job.

### Set up one private preview target

Start with a dedicated read-only test connection and an existing dashboard. Give that connection access only to test data. SQL authors can change column expressions and run author queries, so a viewer filter alone cannot isolate an untrusted author from production data.

Issue separate [service credentials](SERVICE_CREDENTIALS.md) bound to the exact test connection IDs. Both need `catalog:read`, `datasets:read`, `dashboards:read`, `queries:execute` and `releases:read`. Add `releases:write` to the developer and `releases:publish` to the protected deployment job. The developer must have no other write scopes or publish scope. Keep the publisher credential out of the coding agent's environment.

Configure `FLASHBOARD_PROJECT_PREVIEW` on the server with a JSON array like this. Substitute your credential ID, connection IDs, dashboard ID, test tenant column and the browser origin used for embedding. Use the credential's public ID, never its token.

```json
[
  {
    "credentialId": "11111111-1111-4111-8111-111111111111",
    "connectionIds": ["CONNECTION_ID"],
    "dashboardId": "DASHBOARD_ID",
    "tenantField": "tenant",
    "policy": {
      "allowedOrigins": ["https://staging.example.com"],
      "rowFilters": [{ "field": "tenant", "op": "eq", "value": "alpha" }],
      "identity": { "DATASET_ID": { "tenant": "alpha" } },
      "permissions": { "filters": true },
      "expiresIn": 240
    }
  }
]
```

With the generated 0.8.1 Compose deployment, save this array on **one line**, enclosed in single quotes, as `FLASHBOARD_PROJECT_PREVIEW` in the private service `.env`. Run `docker compose up -d --no-build` from the deployment directory. Older Compose files must also add `FLASHBOARD_PROJECT_PREVIEW: ${FLASHBOARD_PROJECT_PREVIEW:-[]}` under the service's `environment`. An empty array disables project preview.

Omit `identity` for a table without SQL identity parameters. Every chart must support the tenant equality filter. Reload the service after configuration changes. No rules means no project preview. The server restricts access to the named developer and dashboard, caps the session at five minutes and rechecks the credential and draft on each request. The developer cannot override this policy or issue live embeds with these scopes.

For parameterized SQL, inject `FLASHBOARD_PROJECT_VALIDATION` privately into the preview and publishing jobs. It maps physical SQL dataset IDs to validation contexts, for example `{"DATASET_ID":{"identity":{"tenant":"alpha"}}}`. Use only the datasets in the affected component. This author validation input is separate from the server's viewer policy.

### Open the draft in your app

Use [the Git workflow](reference/CLI.md#review-analytics-in-git) to pull before editing. Set the target URL and developer credential in the shell. From the application root after editing, run the following.

```sh
flashboard validate
flashboard plan test
private_dir=$(mktemp -d)
flashboard preview test dashboard.one review.json "$private_dir/session.json"
```

Replace `dashboard.one` with the dashboard file name without `.json`. For a custom project directory, pass it last to `preview` and `apply`. The environment label selects the map, while `FLASHBOARD_URL` selects the service. Use new output files outside the analytics directory.

- Read `session.json` only in the trusted staging host. After checking reviewer access, use its `url` as the iframe source. Delete the file when finished. Never print, upload or include it in a PR. The CLI creates it with mode 0600.
- Review the Git diff, the dashboard in the private iframe, the affected dashboards and `review.json`. The review records file hashes, target, draft ID and version, logical changes and a digest of the definitions, dependencies and connection pins. It omits SQL, tenant samples and session credentials.
- Keep the returned `sha256` with the approval in a protected workflow. The hash binds the exact review file. The application repository controls who can approve and run the publishing job. The service does not verify a GitHub review.

### Verify the proposal

Compare the live and draft totals against the same frozen test data. Check a second tenant is denied and inspect both affected dashboards before approving the digest. Run [automated acceptance suites](ANALYTICS_TESTS.md) with `flashboard test`. Require exit 0 before promotion.

### Apply once and recover safely

In the protected publisher job, check out the reviewed files, obtain the **approved** digest from the review and supply the publisher credential. Never compute a fresh approval from an untrusted checkout.

```sh
flashboard apply test review.json "$APPROVED_SHA256"
```

Refresh host sessions after publication. The former draft and old viewer sessions expire. If the client loses the response, rerun the same command with the same inputs. It reads the draft and release before attempting publication. A committed release returns `unchanged` with the original release ID when its versions still match.

If you need to restore the previous definitions, use the same approved review. This works even when the application checkout is unavailable.

```sh
flashboard rollback test review.json "$APPROVED_SHA256"
```

Rollback restores the whole component, advances versions and requires new sessions. Keep both release IDs. For the next edit, pull a fresh baseline into a clean directory and review its diff.

| Result                                                  | What to do                                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `PREVIEW_NOT_ALLOWED`                                   | Check the developer credential ID, connection list, dashboard and configured test rule. |
| `PROJECT_CHANGED`, `REVIEW_MISMATCH`                    | Restore the reviewed files or create a new review.                                      |
| `DRAFT_CHANGED`, `REMOTE_CHANGED`, `CONNECTION_CHANGED` | Inspect the named resource and repeat the pull, review and preview steps.               |
| `DELETIONS_PENDING`                                     | Restore missing definitions. Project publication never executes proposed deletes.       |
| `RELEASE_ROLLED_BACK`                                   | Start a new review if you intend to publish again.                                      |

A review is valid for one service and environment. Moving to a different target requires its own mapping and review. Keep previews restricted to isolated test data.

## Require independent verification on the server

**FlashBoard 0.8.1.** Leave `RELEASE_PROTECTION_DIR` unset to keep the existing release API. Enable it for an isolated, single-writer environment backed by sealed data. Once enabled, the server enforces review for CLI, MCP and direct HTTP publication, even if the caller skips the project workflow.

Consider changing revenue from gross sales to sales after settled refunds. An order shared by two tenants must join refunds on both tenant and order ID. Calculate the reference independently from the underlying tables. For the synthetic example, the review should read as follows.

| Customer |  Gross | After settled refunds | Change | Finance                 | Support      |
| -------- | -----: | --------------------: | -----: | ----------------------- | ------------ |
| Alpha    | $1,200 |                $1,130 |   −$70 | Summary, orders and CSV | Summary only |
| Beta     |   $460 |                  $460 |     $0 | Summary, orders and CSV | Summary only |

[Run the complete example](https://github.com/NexusFox88/FlashBoard/tree/main/examples/metric-review) to see why a correct total can still fail review when support gains export access.

### Configure the trust boundary

1. Register the sources and baseline definitions before enabling protection. Direct connection or asset creation, update, deletion and single-asset restore are blocked in a protected environment. Use drafts for new models and charts. Session revocation remains available.
2. Issue separate service credentials restricted to the relevant connections. The author needs draft write access. The verifier needs `releases:read`, `datasets:read`, `dashboards:read` and `queries:execute`. The example also gives it `embeds:write` for private role checks. Give the publisher `releases:publish`, `datasets:read`, `dashboards:read` and `queries:execute`. Neither verifier nor publisher may have `releases:write`. The verifier cannot publish. The bootstrap administrator cannot act as publisher.
3. Stop writers to the source files. Checkpoint and close the databases. Mount the snapshots read-only, remove write permission bits and compute their SHA-256 digests independently. Use a separate operator-owned directory outside the agent checkout, web root and metadata directory. Only the trusted deployment process may replace its contents.
4. Place three JSON files in that directory. Set `RELEASE_PROTECTION_DIR` to its absolute path in the server environment and restart. For containers, mount the directory and source files read-only at their configured paths.

Example `environment.json` shape. Replace the placeholders with the verifier service credential ID, each registered connection ID and its lowercase 64-character file digest. Never put a token here.

```json
{
  "environment": "refund-review",
  "verifierId": "VERIFIER_CREDENTIAL_UUID",
  "sources": { "REGISTERED_CONNECTION_ID": "SEALED_SOURCE_SHA256" }
}
```

`policy.json` contains the exact authorization rules your trusted job tests. `suite.json` contains its independent assertions. The verifier must read these same files and check their bytes against the binding before issuing sessions or evaluating the suite. Include a revision or digest for external policy code and test logic. Update it when that logic changes. The server checks the file digests and the verifier identity. Your independent job owns the accuracy of the oracle and the mapping from real logins to grants.

The initial snapshot checker supports up to eight native SQLite or DuckDB files of at most 16 MiB each, without pending journals. The example verifies SQLite. Operator JSON files are limited to 1 MiB each. Missing, mutable, mismatched or unsupported sources block review. A live warehouse or a timestamp alone cannot prove snapshot equality. This mode reads bounded files synchronously at review and publication. Use a dedicated small verification environment.

### Inspect the change and submit the decision

Run `flashboard drafts check DRAFT_ID release-options.json`. Inspect the full asset diff as well as `metricImpact`. The latter identifies saved chart references to changed semantic metrics, including ratios and calculations, on both sides. It does not infer SQL lineage or every effect of a dataset or policy edit.

In the trusted job, load the reviewed draft version and any SQL validation context. Compare live and private draft sessions against the same sealed reference for each role. Check both allowed results and explicit permission denials. A network error cannot count as a denial.

```js
const checked = await verifier.checkDraft(draftId, options);
if (!checked.binding) throw new Error("Server protection is disabled");
const passed = await runIndependentChecks(checked);
await verifier.reviewDraft(draftId, {
  ...options,
  binding: checked.binding,
  passed,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
});
if (!passed) throw new Error("Review failed");
```

Here `verifier` is a server-side client. Implement `runIndependentChecks` in your trusted project. The [working verifier](https://github.com/NexusFox88/FlashBoard/blob/main/examples/metric-review/verify.mjs) demonstrates all twelve comparisons and explicit denials. Keep the decision API outside agent tools. Publish through the separate publisher with the same draft version and validation inputs.

Decisions expire within 15 minutes and live only in the current server process. Restarting requires another review. The server checks the environment, draft and validation inputs, pinned dependencies, policy, suite and source bytes again at commit. Retrying a completed publication with the original draft ID and version returns the existing release. Inspect its status before using it. A rollback restores the full dependency component and revokes old sessions. To reapply a reverted change, submit a fresh draft.

| Response                                                           | Recovery                                                                                 |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `REVIEW_REQUIRED`, `REVIEW_FAILED` or `REVIEW_EXPIRED`             | Obtain fresh independent checks and fix any failing cases.                               |
| `REVIEW_*_CHANGED`, `REVISION_CONFLICT` or `RELEASE_GRAPH_CHANGED` | Compare the changed inputs. Rebase if necessary and get another decision.                |
| `REVIEW_SNAPSHOT_UNPROVEN`                                         | Verify the source files match the independently sealed bytes and have no active writers. |
| `REVIEW_SEPARATION_REQUIRED` or `REVIEW_VERIFIER_REQUIRED`         | Use the appropriate separate service identity.                                           |
| `PROTECTED_ASSET`                                                  | Submit the intended definition through the draft workflow.                               |
