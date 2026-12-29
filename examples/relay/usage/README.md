# Track token usage in PostgreSQL

```sh
npm install @flash_board/usage pg
```

Use a server-side PostgreSQL pool and a workspace ID from verified membership. Run `init` once with permission to create the flashboard_usage table. Use one stable ID per provider call. Reuse it on redelivery. A new inference always needs a new ID.

```js
import { Pool } from "pg";
import { createUsageTracker } from "@flash_board/usage";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const tracker = createUsageTracker({ storage: pool });
await tracker.init();

const call = {
  workspaceId: "example",
  requestId: "req-1",
  model: "sample",
  usage: { inputTokens: 30, outputTokens: 10 },
};
await tracker.record(call);
await tracker.record(call);
console.log(await tracker.rows("example")); // one 40-token row on a fresh database
await pool.end();
```

## Connect existing providers

Supply the following source and usage fields to record. To use your own storage, import `normalizeUsage(source, usage)`. It returns input and output counts and drops text and provider metadata.

| source    | usage argument                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- |
| ai-sdk    | [AI SDK](https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text) final event or totalUsage                                 |
| openai    | [Chat Completions](https://developers.openai.com/api/reference/resources/chat) or Responses final usage                       |
| anthropic | [Messages usage](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) including input cache reads and writes |
| litellm   | [SpendLogs row](https://docs.litellm.ai/docs/proxy/cost_tracking) with prompt_tokens and completion_tokens                    |

For one model and one rate schedule per operation, attach this callback to streamText and consume the stream. For mixed models or rates, record each completed step separately with its own ID and rate-specific model label. Never record both steps and totals.

```js
async function onFinish({ totalUsage, finishReason }) {
  if (finishReason === "error") return;
  await tracker.record({ workspaceId, requestId, model, usage: totalUsage });
}
```

Check cancellation and provider errors before writing. Do not count partial deltas, retry unknown calls or infer missing counts. Concurrent identical deliveries return inserted=false for duplicates. Conflicting usage rejects. Scope every read before invoking rows. This small-data API returns a workspace’s complete history ordered by UTC recording time. Supply your own rates to [AIUsageDashboard](https://www.npmjs.com/package/@flash_board/ai-usage). Estimates exclude provider-specific discounts, cache rates and tools.

[Run the full Relay example](https://github.com/NexusFox88/relay-ai-usage-dashboard)
