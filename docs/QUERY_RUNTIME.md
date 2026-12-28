# Diagnose a slow or failed chart

A chart can be waiting for capacity, executing against the database, or already finished with an error. FlashBoard gives each request a server-generated ID so your application, agent and operator can refer to the same run.

Available in **0.8.1**. Keep the service, CLI and renderer on matching versions; see the [upgrade guide](https://flashboard.mintlify.app/upgrade).

[Replay a query across a restart](https://nexusfox88.github.io/FlashBoard/embedded-analytics-observability/#run) with an offline SQLite fixture. Follow the original request through a rollback and deduplicate the records delivered twice.

## A slow chart in two requests

Suppose a 2.1-second request spends 1.8 seconds queued and 0.2 seconds executing. Start with concurrency and account quotas. For another 2.1-second request with 0.1 seconds queued and 1.9 seconds executing, inspect grouping cardinality and source performance first. These are illustrative timings. Neither breakdown measures browser rendering.

Record the response's `X-Request-Id` before retrying. A retry is a separate observation.

## Find the request

Open **Query details** beneath a successful embedded chart. It shows queue time, database execution time, total time and the request ID. A failed chart displays its request ID with the error. The HTTP response also carries `X-Request-Id`; SDK errors expose `error.requestId` and CLI errors include `error.requestId` in JSON.

Chart results include:

```json
{
  "execution": {
    "requestId": "01234567-89ab-cdef-0123-456789abcdef",
    "queueMs": 12,
    "executionMs": 84,
    "totalMs": 105
  }
}
```

Times are milliseconds, rounded to whole numbers. `executionMs` counts time inside admitted database operations, including connection setup and source checks; it is not the database engine's SQL-only timer. `totalMs` runs from diagnostic registration through validation and audit work up to the snapshot; it excludes earlier HTTP upload/authentication time. A completed run may have a slightly larger total than the result captured just before sending the response. Multiple database operations in one HTTP request share one request ID and accumulate their queue/execution time.

## Inspect and cancel with your agent

Use your usual backend/service credential:

```sh
flashboard runs list
flashboard runs get REQUEST_ID
flashboard runs cancel REQUEST_ID
```

The equivalent MCP tools are `flashboard_runs_list`, `flashboard_run_get` and `flashboard_run_cancel`. Cancellation is explicit: a tool or request timeout alone is not proof that a remote query has stopped. Inspect the run after cancellation.

```ts
const recent = await client.listRuns();
const run = await client.getRun(requestId);
if (run.status === "queued" || run.status === "running") {
  await client.cancelRun(requestId);
}
```

A service credential needs `queries:execute` and can inspect/cancel only runs issued by that credential. The bootstrap administrator can inspect all runs. An embedded viewer uses `client.listRuns(dashboardId)`, `client.getRun(requestId, dashboardId)` and `client.cancelRun(requestId, dashboardId)` with its existing scoped token and allowed Origin. It can inspect only that exact signed session's runs. Renewing a session can retain its quota without granting access to earlier sessions' diagnostic records.

| Status       | Meaning and next step                                                                       |
| ------------ | ------------------------------------------------------------------------------------------- |
| `accepted`   | Validation has started; the request has not reached database admission.                     |
| `queued`     | Waiting for a global or identity execution slot. Wait or cancel.                            |
| `running`    | Database operations have been admitted. This can include source validation between queries. |
| `cancelling` | Cancellation was requested; adapter cleanup has not settled yet.                            |
| `completed`  | Request completed successfully.                                                             |
| `failed`     | Inspect `errorCode`; database messages and query values are deliberately omitted.           |
| `cancelled`  | The server stopped the request and will not deliver its result.                             |
| `rejected`   | Quota, queue capacity or queue deadline prevented admission.                                |

Queued cancellation removes the task before it reaches the executor. Active cancellation signals the adapter, discards any late result and retains the slot until the adapter settles. SQLite workers are terminated, DuckDB is interrupted, network drivers close/cancel their request, and the extracted connector subprocess receives the abort signal. Whether the remote database stops immediately depends on its driver/engine; existing statement and transport deadlines remain the fallback. A cancelled run is **not** a guarantee that every remote engine has acknowledged termination.

The React renderer cancels superseded chart requests when filters change, a session/client is replaced or the chart unmounts. Direct SDK callers can pass `{ signal }` to `query` or to `queryChart` options. Closing an HTTP response before completion also requests cancellation. `AbortSignal` cancellation returns SDK `REQUEST_CANCELLED`; server-side cancellation returns `QUERY_CANCELLED`.

### Why did a chart get a 429?

Look up the failed chart's request ID. In 0.8.1, the queue checks the deadline again when a database slot opens. A delayed timer can make `queueMs` longer than the configured wait. The expired operation still stops before reaching the driver.

| Error code                | What happened                                                | What to do                                                                                        |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `QUERY_QUEUE_TIMEOUT`     | The query waited too long for a slot.                        | Check slow runs and occupied slots. Retry only if the chart still needs the result.               |
| `QUERY_QUEUE_FULL`        | The process or this identity had no waiting space.           | Reduce simultaneous refreshes and cancel obsolete work.                                           |
| `IDENTITY_QUOTA_EXCEEDED` | The identity used its request allowance.                     | Wait for the next 60-second window. Keep the existing quota key on renewal.                       |
| `IDENTITY_CAPACITY`       | The process reached its limit for distinct quota identities. | Check for a new quota key on every request. Reuse the stable key for the intended tenant or user. |

For a timeout on the first database operation, expect `rejected`, zero `executionMs` and no `startedAt`. A request that already completed another database operation retains that earlier execution time. A cancellation during the handoff can also leave `startedAt` absent. Check the status and cancellation reason before deciding to retry.

### Find out who stopped a request

In 0.8.1, the native PostgreSQL adapter also asks PostgreSQL to cancel a running statement. It opens one short-lived connection with the same credentials and checks the database, role, backend ID and transaction marker before sending the request. A cancelled chart should free a lock wait before the five-second statement timeout. If the extra connection or cancellation is denied, FlashBoard closes the original connection and the database timeout still applies. Keep connection headroom for cancellations. Do not grant an application role permission to signal other users' sessions.

In 0.8.1, a cancelled run reports `cancellationReason`. The first cancellation wins. `manual` means someone called the cancellation endpoint, while `disconnect` means the HTTP response closed before completion. An interrupted connection cannot tell you whether the user navigated away or the network failed.

With the bootstrap administrator, `flashboard runs list` also returns a process-wide `summary`. Scoped credentials and viewer sessions receive only their own runs. Use `active` for occupied execution slots and `queued` for waiting work. When a tenant reports a slow chart, check whether the queue is growing before raising concurrency.

- Add `completed`, `failed`, `rejected` and `cancelled` to count terminal runs. A slow success counts once as completed.
- `queueFull`, `queueTimeout` and `rateLimited` break down rejections. `manual` and `disconnect` break down cancellations. Do not add these to the total again.
- Compare two snapshots from the same process. Counters include other database work such as dataset setup. They survive eviction of individual records and reset at restart.

## Give each tenant a fair share

Configure the service process. These defaults are intentionally bounded:

| Environment variable         | Default | Allowed range | Controls                                                             |
| ---------------------------- | ------- | ------------- | -------------------------------------------------------------------- |
| `QUERY_CONCURRENCY`          | 8       | 1–64          | Concurrent database operations across the process.                   |
| `QUERY_IDENTITY_CONCURRENCY` | 4       | 1–64          | Concurrent operations for one quota identity.                        |
| `QUERY_QUEUE_LIMIT`          | 32      | 0–128         | Total waiting database operations. Zero rejects instead of queueing. |
| `QUERY_IDENTITY_QUEUE_LIMIT` | 16      | 0–128         | Waiting operations for one identity.                                 |
| `QUERY_QUEUE_TIMEOUT_MS`     | 10000   | 50–30000      | Maximum time spent in each queue wait.                               |
| `QUERY_REQUESTS_PER_MINUTE`  | 600     | 1–100000      | Database-backed HTTP requests per identity per 60-second window.     |

The count begins at the first admission attempt. A multi-operation request consumes one count; rejected or cancelled attempts do not refund it. Metadata-only calls do not consume this query quota; HTTP socket/handler/body limits remain separate. A busy identity does not block a different identity with available capacity. There is no query cache.

Service credentials use their credential ID as their quota identity. All bootstrap-admin work shares one administrator bucket. Embedded requests use `quotaKey`, which **your authenticated backend** supplies when issuing a session:

```ts
// Backend only. Resolve membership from your application's trusted login state.
await client.createEmbed(dashboardId, {
  allowedOrigins: [rendererOrigin],
  rowFilters: [{ field: "tenant_id", op: "eq", value: membership.tenantId }],
  quotaKey: opaqueTenantKey,
  expiresIn: 900,
});
```

Choose a stable, non-secret, namespaced opaque tenant or user identifier (1–128 characters). Reuse it on renewal and across dashboards if they should share one allowance. Do not use a fresh random value per session and never accept it from browser input. The signed token is readable, so a quota key must not contain private user information. Quotas do not authorize data: keep row restrictions and SQL identity policies unchanged.

The generated authenticated adapter accepts a trusted `grant.quotaKey`. The generated OIDC host derives a stable SHA-256 key from the host origin, verified issuer and authorized tenant membership. Without a key, all embedded viewers of the same dashboard share a bucket. The local starter uses this dashboard fallback.

HTTP 429 errors identify the cause: `IDENTITY_QUOTA_EXCEEDED`, `QUERY_QUEUE_FULL`, `QUERY_QUEUE_TIMEOUT`, or `IDENTITY_CAPACITY` (the bounded identity registry is full). They include a conservative `Retry-After: 60`. Avoid retry loops: reduce parallel queries or wait before retrying. Increasing a queue only trades immediate rejection for more waiting; it does not increase database capacity.

## Correlate iframe notifications and audit

The existing chart notification `requestId` is a renderer-local value used to pair `loading` with `success`/`error`. Successful and failed requests additionally include `serverRequestId` when available. Use that value to find the server run or its existing `query.execute` audit entries. The generated observer keeps source/origin/channel/sequence validation and forwards only the validated UUID; it does not send SQL, filters, results, credentials or raw errors across windows. Transport failures before the service responds may have no server ID.

Run records keep the request ID, status, timestamps, cumulative timings, actor kind, cancellation reason and safe error codes. They are process-local, retain at most 1,000 recent/active records under the HTTP admission bound, and list the newest 100 visible records. In 0.8.1, a run moves to the top when it finishes, so a long query remains visible even after many shorter calls. Fetch a known ID directly while it remains retained. They are not a permanent audit archive. Diagnostic reads/cancellation do not create more run records. Rate buckets retain at most 10,000 identities and reclaim expired idle entries at capacity.

Restarting clears diagnostic records and quota windows. There is no cross-instance quota enforcement, durable query scheduler, billing meter or external metrics exporter. Keep the supported single-process deployment and use your proxy/observability system for broader operational controls. Existing persisted audit records remain separate from these short-lived diagnostics.

## Diagnose an author query

This runs the real, bounded, read-only query; it is not an EXPLAIN-only operation and has the same source cost and limits as a normal query.

```sh
flashboard query diagnose query.json
```

SDK: `client.diagnoseQuery(query)`. MCP: `flashboard_query_diagnose` with `{input: query}`. HTTP: `POST /api/query/diagnose`, using the `queryExecution` input schema. Supply temporary SQL identity simulation only from your trusted author environment. A bootstrap credential or a service credential with **both `datasets:read` and `queries:execute`** plus access to every referenced connection is required. Embed tokens and query-only service credentials cannot access this endpoint.

The report contains:

- `outcome`: `completed` or `failed`. A successfully generated report returns HTTP 200 even when its diagnostic query failed; Agent workflows must inspect this field. Authorization/input failures remain ordinary HTTP errors.
- `requestId` and `execution`: the same identifier, queue/execution/total durations and status used by `runs get`. Failures remain failed runs.
- `source`: registered dataset ID, connection ID, baseline version and table/SQL kind. Use asset history and metric detail endpoints to inspect the corresponding author definitions.
- `statements`: SQL at the native adapter's bound-statement boundary, parameter types and count. Bound values and result rows are omitted. At most eight statements and 65,536 characters per statement are returned; `truncated` explicitly marks clipping. Statement parameters retain their adapter placeholder order.
- `driver`: recognized driver error code and, where available, a bounded one-based character position. PostgreSQL SQLSTATEs such as `42703` (missing column) and `22012` (division by zero) help locate the problem without returning raw database messages, causes, credentials or value-bearing details. A position refers to the captured statement, not necessarily the original source SQL.
- `error`: the public error code/message, safe failure category where known, and a concrete next action. Successful reports return only result columns, row count and truncation status.

Native PostgreSQL, MySQL-family, SQLite, DuckDB, ClickHouse, Trino and SQL Server paths capture statements through their existing execution boundary. Extracted/custom adapters that do not expose their statement leave `statementCapture: "unavailable"`; no SQL is invented. `phase: "unknown"` explicitly covers failures whose stage cannot be established. Compilation/validation can fail before a statement exists. This is not a database query plan, SQL optimizer or full physical lineage system.

For example, after a source column is renamed, inspect the failure category and captured SQL, refresh the connection catalog, then inspect `datasets check`. Update the dataset/semantic view with the version you inspected, validate dependent charts and publish a checked draft. If a SQL parameter causes `22012`, repair the denominator logic or input and rerun diagnostics. Do not remove tenant predicates, identity parameters or version conditions to make the query succeed.

Private model SQL can contain authored literals and internal identifiers. Keep this report in the backend/author channel; never forward it to iframe viewers. Captured SQL and driver diagnostics are request-local and are not added to the public run list or audit journal. No diagnostic service or storage is introduced.

For a successful chart query, [inspect the point and its saved metric revision](EXPLAINING_RESULTS.md#inspect-a-single-data-point) using the viewer’s request ID. Use the same ID with `flashboard query trace REQUEST_ID` on 0.8.1 while the trace is in memory. The journal only stores the outcome.

## Collect operations

**Available in 0.8.1.** Use `GET /api/operations` to follow a query, release or access change across service restarts. Start with a request ID from your application. Collection is off by default.

Set `OPERATIONS_RETENTION=20000` on the single writer and restart. This keeps the last 20,000 terminal events in `DATA_DIR/operations.sqlite`, separate from the metadata snapshot. Retention counts events, independent of their age. The range is 1 to 1,000,000. Zero disables collection and leaves any existing file on disk. Protect the directory as private. Export before restoring metadata or replacing a volume.

Issue a dedicated [service credential](SERVICE_CREDENTIALS.md) with `scopes: ["operations:read"]` and `connectionIds: "*"`. Only that credential can read the stream. Keep it in the collector's secret store. No browser needs it.

```js
async function collect(cursor, sink) {
  const url = new URL("/api/operations", process.env.FLASHBOARD_URL);
  if (cursor) {
    url.searchParams.set("stream", cursor.stream);
    url.searchParams.set("after", String(cursor.after));
  }
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + process.env.OPERATIONS_TOKEN },
    redirect: "error",
  });
  if (!response.ok) throw new Error((await response.json()).error.code);
  const { stream, next, high, events } = await response.json();
  await sink.upsertByOperationId(events);
  await sink.saveCursor({ stream, after: next });
  return next < high;
}
```

Start without a cursor. Drain pages until caught up, then poll. Each page defaults to 100 events and supports `limit` up to 500. Store the cursor after the sink acknowledges the batch. A crash between writes replays the same IDs. For each HTTP operation, join `operationId` to the response's `X-Request-Id`. Cancellation uses the original query ID. A signing key change detected at restart gets a new ID. `version` identifies the service package, `revision` the checked draft or release version where available.

- `409 OPERATIONS_GAP` means a stream changed, a cursor moved beyond the high watermark or rows are missing. Stop and compare the last durable batch with the service log. Record the lost interval before deliberately resuming at `details.first - 1` with the reported stream. A new stream after restore cannot recover events from the old database.
- `503 OPERATIONS_WRITE_FAILED` means an append failed. Alert on the same log code and its operation ID. Pause traffic, repair storage and reconcile before restarting. The error latch is process-local. Event collection and the business write are separate transactions. A crash between them can lose an event.
- `409 OPERATIONS_DISABLED` means the service is running without collection. Check the setting on the active writer.

The export covers query outcomes, independent reviews, publication, rollback, revocation and signing key changes. It excludes request bodies, SQL, filter values and tokens. Subjects are pseudonyms local to this stream. A request rejected before authentication may have an unknown subject. Keep ingress logs for requests rejected before routing. To rehearse recovery on synthetic data, run `node --test tests/g14/operations.test.mjs` after building.
