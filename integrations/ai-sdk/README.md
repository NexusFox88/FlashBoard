# Vercel AI SDK 7 usage tracking with PostgreSQL

Count tokens per workspace and model step in `generateText` and `streamText`. FlashBoard records a tool call and its follow-up answer separately. Replaying a completed step leaves the totals unchanged. You can query the resulting table directly without running a BI service.

```sh
npm install @flash_board/ai-sdk 'ai@^7.1.23' pg
```

Use Node.js 22 or later. Keep the pool, provider credentials and workspace authorization on your server.

## Record a generation

Create the table once during database setup with `await tracker.init()`. Your application role needs read and insert access to `flashboard_usage`. Use your existing AI SDK model and pass a workspace ID from your authenticated server context.

```js
import { streamText } from "ai";
import pg from "pg";
import { createUsageTracker, usageTelemetry } from "@flash_board/ai-sdk";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const tracker = createUsageTracker({ storage: pool });
await tracker.init(); // Move this to a migration in production.

export function answer({
  model,
  prompt,
  workspaceId,
  requestId,
  onUnrecorded,
}) {
  return streamText({
    model,
    prompt,
    telemetry: usageTelemetry({
      tracker,
      workspaceId,
      requestId,
      onUnrecorded,
    }),
  });
}

export async function usageFor(workspaceId) {
  return tracker.rows(workspaceId);
}
```

Consume the response in your UI or call `await result.consumeStream()` on the server. Use the same telemetry option with `await generateText(...)`. AI SDK per-call integrations replace the global list. To keep existing integrations, include them in the returned `integrations` array.

## Attribute cache, reasoning and cost to a customer

In 0.2, rerun `tracker.init()` as the table owner **before upgrading writers**. This adds one nullable JSONB column, `sdk_detail`. Historical rows keep their counts and have unknown costs. The application still needs only SELECT and INSERT. Use globally unique, server-authorized workspace IDs. Organization, project, actor and payer labels are for reporting and do not grant access.

For reported charges use **direct lifecycle callbacks**. AI SDK removes provider metadata from privacy-filtered telemetry. Keep `usageTelemetry` for counts and rate-card estimates only. Choose one integration per call. If your app already sets step callbacks, invoke both handlers explicitly.

```js
import { generateText } from "ai";
import { usageCallbacks } from "@flash_board/ai-sdk";

export async function run({
  model,
  prompt,
  tracker,
  workspaceId,
  requestId,
  onUnrecorded,
}) {
  return generateText({
    model,
    prompt,
    ...usageCallbacks({
      tracker,
      workspaceId,
      requestId,
      onUnrecorded,
      attribution: {
        organizationId: "org-1",
        projectId: "support",
        actorId: "user-42",
        payer: "organization",
        payerId: "connection-7",
      },
      pricing: ({ provider, model }) => {
        if (provider !== "gateway" || model !== "example/model") return null;
        // Illustrative USD per million tokens. Use your contracted rates.
        return {
          version: "standard-v1",
          uncached: "2",
          cacheRead: "0.25",
          cacheWrite: "3",
          text: "5",
          reasoning: "8",
        };
      },
    }),
  });
}
```

The same callbacks work with `streamText`. Consume the stream. Derive `payer` from the credential actually selected for that call. Use an opaque account ID for `payerId`. Never pass an API key. If a tool loop switches payers, bind the callbacks separately per payer.

For 120 input tokens including 30 cache reads and 10 cache writes, the uncached count is 80. For 50 output tokens including 12 reasoning tokens, the text count is 38. At the rates above the estimate is **$0.0004835**. Total consumption is 170 tokens. Adding the subsets again would overstate both usage and cost.

| Field          | Meaning                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `estimateUsd`  | Exact decimal estimate at the captured rates. A missing required price or ambiguous split leaves the estimate null. |
| `reportedUsd`  | Charge reported by the provider for this step. Zero is valid.                                                       |
| `costUsd`      | Reported amount when present, otherwise the estimate. The `basis` is reported, estimated or unknown.                |
| `chargeSource` | Distinguishes gateway totals, inference-only amounts and custom sources.                                            |

The default [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/observability-and-spend/response-metadata) reader prefers `gatewayCost`, then `cost + surchargeCost`. A lone `cost` is labeled `gateway-inference` and may exclude surcharges. Market price is ignored. For other providers, supply a synchronous `readCharge(metadata, { provider, model })` returning `{ usd: "0.0012", source: "provider-total" }` only for a trusted per-step amount, otherwise null. Never attach a whole-run charge to multiple steps. Rates and charges accept nonnegative USD decimal strings with up to 12 fractional places. Estimates exclude tiers, discounts and non-token fees. Reconcile against your provider invoice separately.

```js
const steps = await tracker.costRows(workspaceId);
const totals = await tracker.costSummary(workspaceId);
const company = await tracker.costSummary(workspaceId, {
  includePersonal: false,
});
```

`costRows` returns each step's counts, timestamp and `detail` including the captured rate card. For small workspaces, use it to investigate a disputed step. `costSummary` groups by attribution, provider, model, basis and charge source. Aggregate counts and USD values are decimal strings. Unpriced groups retain null costs. The organization-only filter excludes both personal and unclassified payers. Always filter by authorized workspace before exposing these server-side results.

To integrate a different ledger, call `tokenBreakdown(usage)` or `measureStep({ usage, provider, model, rateCard, charge })` on one SDK step. `input` and `output` are inclusive totals. Use `uncached` for systems that add cache counters separately. Missing counters are inferred only when the total determines them uniquely. Contradictory counters are rejected. Reuse the same rate version and attribution for retries. A conflicting replay leaves the original row intact.

## Verify the numbers

For request `job-42`, a tool step with 4 input and 2 output tokens followed by an answer with 10 input and 3 output tokens produces two rows, `job-42:0` and `job-42:1`. The total is **14 input and 5 output tokens**. Adding the generation total again would double-count it.

```sql
SELECT model, count(*) AS steps,
       sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens
FROM flashboard_usage
WHERE workspace = $1
GROUP BY model;
```

Bind the authorized workspace as a parameter. For smaller datasets, `tracker.rows(workspaceId)` returns `{ id, model, day, input, output }` for each step. The day is the UTC recording date. The model is the SDK model identifier, which can be a gateway alias. These counts do not determine an invoice.

## Handle missing or disputed usage

Supply an asynchronous `onUnrecorded({ workspaceId, requestId, reason })` handler that saves the reconciliation key in your application's durable queue. The request ID in the callback already includes the step suffix.

| Signal              | What to check                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `incomplete`        | The provider failed, the finish reason was unknown or a counter was absent. Preserve the key and check provider records. Explicit zeros are valid. |
| `write-unconfirmed` | The step failed validation, the write failed or it conflicted with an existing row. Read the row by workspace and step key before retrying.        |

Use a different server-generated request ID for every actual generation. Reuse an ID only for delivery of the same event. A workspace ID may contain up to 256 characters and a request ID up to 239. Avoid surrounding whitespace. PostgreSQL enforces uniqueness on workspace and step key. Reserve the request in your application before calling the provider if you must prevent repeated inference. An abort or process exit can prevent callbacks from running.

The adapter disables input and output recording and persists only identifiers, counters, explicitly configured attribution and pricing details. It does not persist prompts, responses, tool arguments or provider error details.

## Reproduce without an API key

In the [package source](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/ai-sdk), use Node 24, run `npm ci`, set `TEST_PG` to a disposable loopback PostgreSQL database, then run `npm test`. The tests use AI SDK model fixtures, real SDK callbacks and PostgreSQL. They cover concurrent delivery, tenant boundaries, zero counts, an incomplete stream, provider failure and conflicting replays.
