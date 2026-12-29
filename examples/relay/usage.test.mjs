import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeUsage } from "./usage/index.mjs";
const expected = { input: 30, output: 10 };
for (const [name, source, payload] of [
  [
    "AI SDK final step and aggregate",
    "ai-sdk",
    {
      usage: { inputTokens: 7, outputTokens: 2 },
      totalUsage: { inputTokens: 30, outputTokens: 10 },
    },
  ],
  [
    "OpenAI Chat Completions",
    "openai",
    {
      usage: {
        prompt_tokens: 30,
        completion_tokens: 10,
        prompt_tokens_details: { cached_tokens: 15 },
      },
    },
  ],
  [
    "OpenAI Responses",
    "openai",
    {
      usage: {
        input_tokens: 30,
        output_tokens: 10,
        output_tokens_details: { reasoning_tokens: 6 },
      },
    },
  ],
  [
    "Anthropic Messages cache buckets",
    "anthropic",
    {
      usage: {
        input_tokens: 8,
        cache_creation_input_tokens: 12,
        cache_read_input_tokens: 10,
        output_tokens: 10,
      },
    },
  ],
  [
    "LiteLLM SpendLogs row",
    "litellm",
    {
      prompt_tokens: 30,
      completion_tokens: 10,
      spend: 0.002,
      request_id: "r1",
    },
  ],
])
  test(name, () => assert.deepEqual(normalizeUsage(source, payload), expected));
test("Incomplete, unsafe and unsupported counts fail closed", () => {
  for (const inputTokens of [
    -1,
    0.5,
    "12",
    null,
    undefined,
    Number.MAX_SAFE_INTEGER,
  ])
    assert.throws(() =>
      normalizeUsage("ai-sdk", { inputTokens, outputTokens: 1 }),
    );
  assert.throws(() => normalizeUsage("other", {}));
  assert.throws(() => normalizeUsage("openai", { usage: null }));
  assert.deepEqual(
    normalizeUsage("ai-sdk", { inputTokens: 0, outputTokens: 0 }),
    { input: 0, output: 0 },
  );
});
