import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { generateText, isStepCount, jsonSchema, streamText, tool } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import pg from "pg";
import { createUsageTracker, usageTelemetry } from "@flash_board/ai-sdk";

function counts(input: number | undefined, output: number) {
  return {
    inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: output, text: output, reasoning: 0 },
  };
}

test("AI SDK 7 records each tool step once and flags incomplete streams", async (t) => {
  assert.ok(
    process.env.TEST_PG,
    "Set TEST_PG to a disposable local PostgreSQL database",
  );
  assert(
    ["127.0.0.1", "localhost"].includes(new URL(process.env.TEST_PG).hostname),
  );
  const storage = new pg.Pool({ connectionString: process.env.TEST_PG });
  const tracker = createUsageTracker({ storage });
  await tracker.init();
  const a = randomUUID(),
    b = randomUUID(),
    id = randomUUID();
  t.after(async () => {
    await storage.query(
      "delete from flashboard_usage where workspace in ($1,$2)",
      [a, b],
    );
    await storage.end();
  });
  const gaps: unknown[] = [];
  const config = (workspaceId: string, requestId = id) =>
    usageTelemetry({
      tracker,
      workspaceId,
      requestId,
      onUnrecorded: (gap: unknown) => {
        gaps.push(gap);
      },
    });
  const telemetry = config(a);
  const model = new MockLanguageModelV4({
    modelId: "example",
    doGenerate: [
      {
        content: [
          {
            type: "tool-call",
            toolCallId: "sample",
            toolName: "lookup",
            input: "{}",
          },
        ],
        finishReason: { unified: "tool-calls", raw: "tool_calls" },
        warnings: [],
        usage: counts(4, 2),
      },
      {
        content: [{ type: "text", text: "done" }],
        finishReason: { unified: "stop", raw: "stop" },
        warnings: [],
        usage: counts(10, 3),
      },
    ],
  });
  const result = await generateText({
    model,
    prompt: "Never store this",
    telemetry,
    stopWhen: isStepCount(2),
    tools: {
      lookup: tool({
        inputSchema: jsonSchema<Record<string, never>>({
          type: "object",
          properties: {},
        }),
        execute: async () => "private",
      }),
    },
  });
  assert.equal(result.steps.length, 2);
  const first = result.steps[0];
  await Promise.all(
    [0, 1].map(() => telemetry.integrations[0].onStepEnd(first)),
  );
  await config(b).integrations[0].onStepEnd(first);
  const recorded = await tracker.rows(a);
  assert.deepEqual(recorded.map((r) => [r.id, r.input, r.output]).sort(), [
    [id + ":0", 4, 2],
    [id + ":1", 10, 3],
  ]);
  assert.equal((await tracker.rows(b)).length, 1);
  assert.deepEqual(gaps, []);
  await telemetry.integrations[0].onStepEnd({
    ...first,
    usage: { ...first.usage, inputTokens: 15 },
  });
  const streamId = randomUUID();
  const stream = streamText({
    model: new MockLanguageModelV4({
      doStream: {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: "answer" },
            { type: "text-end", id: "t" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: "stop" },
              usage: counts(undefined, 1),
            },
          ],
        }),
      },
    }),
    telemetry: config(a, streamId),
    prompt: "Sensitive input",
  });
  await stream.consumeStream();
  assert.equal(await stream.text, "answer");
  assert.deepEqual(gaps, [
    { workspaceId: a, requestId: id + ":0", reason: "write-unconfirmed" },
    { workspaceId: a, requestId: streamId + ":0", reason: "incomplete" },
  ]);
  assert.deepEqual(await tracker.rows(a), recorded);
});

test("provider failures are attributed to their step without capturing content", async () => {
  const events: unknown[] = [];
  const telemetry = usageTelemetry({
    workspaceId: "store",
    requestId: "job",
    tracker: {
      record: async () => {
        throw Error("unexpected record");
      },
    },
    onUnrecorded: (gap) => {
      events.push(gap);
    },
  });
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw Error("provider unavailable");
    },
  });
  await assert.rejects(
    generateText({ model, telemetry, prompt: "sensitive", maxRetries: 0 }),
    /provider unavailable/,
  );
  assert.deepEqual(events, [
    { workspaceId: "store", requestId: "job:0", reason: "incomplete" },
  ]);
});
test("a zero is valid and only the counters reach storage", async () => {
  const records: unknown[] = [];
  const telemetry = usageTelemetry({
    workspaceId: "w",
    requestId: "id",
    tracker: {
      record: async (row) => {
        records.push(row);
        return { input: 0, output: 0, inserted: true };
      },
    },
    onUnrecorded: () => assert.fail("unexpected gap"),
  });
  const model = new MockLanguageModelV4({
    modelId: "model",
    doGenerate: {
      content: [{ type: "text", text: "private" }],
      finishReason: { unified: "stop", raw: "stop" },
      warnings: [],
      usage: counts(0, 0),
    },
  });
  await generateText({ model, telemetry, prompt: "sensitive" });
  assert.deepEqual(records, [
    {
      workspaceId: "w",
      requestId: "id:0",
      model: "model",
      source: "ai-sdk",
      usage: { inputTokens: 0, outputTokens: 0 },
    },
  ]);
});
