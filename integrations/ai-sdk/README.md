# Vercel AI SDK 7 usage tracking with PostgreSQL

Count tokens per workspace and model step in `generateText` and `streamText`. FlashBoard records a tool call and its follow-up answer separately. Replaying a completed step leaves the totals unchanged. You can query the resulting table directly without running a BI service.

```sh
npm install @flash_board/ai-sdk ai@^7.1.23 pg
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
| `write-unconfirmed` | The write failed or conflicted with an existing row. Read the row by workspace and step key before retrying.                                       |

Use a different server-generated request ID for every actual generation. Reuse an ID only for delivery of the same event. A workspace ID may contain up to 256 characters and a request ID up to 239. Avoid surrounding whitespace. PostgreSQL enforces uniqueness on workspace and step key. Reserve the request in your application before calling the provider if you must prevent repeated inference. An abort or process exit can prevent callbacks from running.

The adapter disables input and output recording and forwards only the workspace, step key, model identifier and token counts to [the usage tracker](https://www.npmjs.com/package/@flash_board/usage). It does not persist prompts, responses, tool arguments or provider error details.

## Reproduce without an API key

In the [package source](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/ai-sdk), use Node 24, run `npm ci`, set `TEST_PG` to a disposable loopback PostgreSQL database, then run `npm test`. The tests use AI SDK model fixtures, real SDK callbacks and PostgreSQL. They cover concurrent delivery, tenant boundaries, zero counts, an incomplete stream, provider failure and conflicting replays.
