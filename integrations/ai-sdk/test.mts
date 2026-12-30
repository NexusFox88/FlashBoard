import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { generateText, isStepCount, jsonSchema, streamText, tool } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import pg from "pg";
import {
  createUsageTracker,
  usageTelemetry,
  usageCallbacks,
} from "@flash_board/ai-sdk";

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

import {
  tokenBreakdown,
  measureStep,
  gatewayCharge,
} from "@flash_board/ai-sdk";
const rateCard = {
  version: "winter",
  uncached: "2",
  cacheRead: "0.25",
  cacheWrite: "3",
  text: "5",
  reasoning: "8",
};
const usage = {
  inputTokens: 120,
  outputTokens: 50,
  inputTokenDetails: {
    noCacheTokens: 80,
    cacheReadTokens: 30,
    cacheWriteTokens: 10,
  },
  outputTokenDetails: { textTokens: 38, reasoningTokens: 12 },
};

test("five disjoint buckets and exact USD estimates, even for fractions of a cent", () => {
  const step = { usage, provider: "example", model: "atlas", rateCard };
  assert.deepEqual(tokenBreakdown(usage), {
    input: 120,
    output: 50,
    uncached: 80,
    cacheRead: 30,
    cacheWrite: 10,
    text: 38,
    reasoning: 12,
  });
  assert.equal(measureStep(step).costUsd, "0.0004835");
  assert.equal(
    measureStep({ ...step, rateCard: { ...rateCard, reasoning: undefined } })
      .basis,
    "unknown",
  );
  assert.equal(
    measureStep({ ...step, usage: { inputTokens: 5, outputTokens: 3 } })
      .estimateUsd,
    null,
  );
  assert.equal(
    measureStep({ ...step, usage: { inputTokens: 0, outputTokens: 0 } })
      .costUsd,
    "0",
  );
  assert.equal(
    measureStep({
      ...step,
      usage: { inputTokens: 0, outputTokens: 0 },
      rateCard: undefined,
    }).costUsd,
    null,
  );
  assert.throws(() => tokenBreakdown({ ...usage, inputTokens: 119 }));
  assert.throws(() => tokenBreakdown({ ...usage, outputTokens: 51 }));
  assert.throws(() => tokenBreakdown({ ...usage, inputTokens: -1 }));
  assert.throws(() =>
    measureStep({ ...step, charge: { usd: "-10", source: "invoice" } }),
  );
  const zero = measureStep({
    ...step,
    charge: { usd: "0.0000", source: "credit" },
  });
  assert.equal(zero.basis, "reported");
  assert.equal(zero.costUsd, "0");
  assert.equal(zero.estimateUsd, "0.0004835");
  assert.deepEqual(
    gatewayCharge({
      gateway: {
        cost: "0.01",
        gatewayCost: "0.012",
        surchargeCost: "0.002",
        marketCost: "4",
      },
    }),
    { usd: "0.012", source: "gateway-total" },
  );
  assert.equal(
    gatewayCharge({ gateway: { cost: "0.01", surchargeCost: "0.002" } })?.usd,
    "0.012",
  );
  assert.equal(
    gatewayCharge({ gateway: { cost: "0.01" } })?.source,
    "gateway-inference",
  );
  assert.equal(gatewayCharge({ gateway: { marketCost: "1" } }), null);
});

test("step ledger freezes rates and payer, separates organizations and personal keys, drops raw fields", async (t) => {
  const uri = process.env.TEST_PG;
  assert.ok(uri && ["127.0.0.1", "localhost"].includes(new URL(uri).hostname));
  const storage = new pg.Pool({ connectionString: uri });
  const tracker = createUsageTracker({ storage });
  await tracker.init();
  const workspaceId = randomUUID(),
    other = randomUUID();
  t.after(async () => {
    await storage.query(
      "DELETE FROM flashboard_usage WHERE workspace IN ($1,$2)",
      [workspaceId, other],
    );
    await storage.end();
  });
  const gaps: string[] = [];
  const config = {
    tracker,
    workspaceId,
    requestId: "same",
    onUnrecorded: (g: { reason: string }) => {
      gaps.push(g.reason);
    },
    pricing: () => rateCard,
    attribution: {
      payer: "organization" as const,
      organizationId: "org",
      projectId: "proj",
      actorId: "actor",
      payerId: "account",
      secret: "DO_NOT_STORE",
    },
  };
  const telemetry = usageCallbacks(config);
  const result = await generateText({
    ...telemetry,
    prompt: "DO_NOT_STORE",
    model: new MockLanguageModelV4({
      modelId: "atlas",
      doGenerate: {
        content: [{ type: "text", text: "DO_NOT_STORE" }],
        finishReason: { unified: "stop", raw: "stop" },
        warnings: [],
        usage: {
          inputTokens: {
            total: 120,
            noCache: 80,
            cacheRead: 30,
            cacheWrite: 10,
          },
          outputTokens: { total: 50, text: 38, reasoning: 12 },
          raw: { secret: "DO_NOT_STORE" },
        },
        providerMetadata: {
          gateway: {
            gatewayCost: "0.0003",
            marketCost: "9",
            secret: "DO_NOT_STORE",
          },
        },
      },
    }),
  });
  const step = result.steps[0];
  const end = telemetry.onStepEnd;
  await Promise.all([end(step), end(step)]);
  const personal = usageCallbacks({
    ...config,
    requestId: "personal",
    attribution: { payer: "personal" },
  });
  const noCharge = { ...step, providerMetadata: undefined };
  await Promise.all([
    personal.onStepEnd(noCharge),
    personal.onStepEnd(noCharge),
  ]);
  await usageCallbacks({
    ...config,
    workspaceId: other,
  }).onStepEnd(noCharge);
  await tracker.record({
    workspaceId,
    requestId: "old",
    model: "atlas",
    usage: { inputTokens: 5, outputTokens: 1 },
  });
  assert.deepEqual(gaps, []);
  for (const changes of [
    { pricing: () => ({ ...rateCard, version: "new" }) },
    { attribution: { payer: "personal" as const } },
    { readCharge: () => ({ usd: "1", source: "override" }) },
  ]) {
    await usageCallbacks({ ...config, ...changes }).onStepEnd(step);
  }
  assert.deepEqual(gaps, Array(3).fill("write-unconfirmed"));
  const rows = await tracker.costRows(workspaceId);
  assert.equal(rows.length, 3);
  const detail = rows.find((r) => r.id === "same:0")!.detail!;
  assert.equal(detail.reportedUsd, "0.0003");
  assert.equal(detail.estimateUsd, "0.0004835");
  assert.equal(detail.costUsd, "0.0003");
  assert.equal(detail.attribution.actorId, "actor");
  assert.equal(detail.cacheRead, 30);
  assert.equal(detail.cacheWrite, 10);
  assert.equal(detail.reasoning, 12);
  assert.equal(rows.find((r) => r.id === "old")!.detail, null);
  assert(!JSON.stringify(rows).includes("DO_NOT_STORE"));
  const all = await tracker.costSummary(workspaceId);
  assert.deepEqual(all.map((r) => r.basis).sort(), [
    "estimated",
    "reported",
    "unknown",
  ]);
  assert.equal(all.find((r) => r.basis === "unknown")!.costUsd, null);
  const org = await tracker.costSummary(workspaceId, {
    includePersonal: false,
  });
  assert.equal(org.length, 1);
  assert.equal(org[0].costUsd, "0.0003");
  assert.equal((await tracker.costSummary(other))[0].costUsd, "0.0004835");
});

test("stream hooks read the gateway total while filtered telemetry stays estimate-only", async (t) => {
  const uri = process.env.TEST_PG;
  assert.ok(uri && ["127.0.0.1", "localhost"].includes(new URL(uri).hostname));
  const storage = new pg.Pool({ connectionString: uri });
  const tracker = createUsageTracker({ storage });
  await tracker.init();
  const workspaceId = randomUUID();
  t.after(async () => {
    await storage.query("DELETE FROM flashboard_usage WHERE workspace=$1", [
      workspaceId,
    ]);
    await storage.end();
  });
  const gaps: unknown[] = [];
  for (const direct of [true, false]) {
    const config = {
      tracker,
      workspaceId,
      requestId: direct ? "direct" : "filtered",
      pricing: () => rateCard,
      onUnrecorded: (g: unknown) => {
        gaps.push(g);
      },
    };
    const result = streamText({
      ...(direct
        ? usageCallbacks(config)
        : { telemetry: usageTelemetry(config) }),
      prompt: "private",
      model: new MockLanguageModelV4({
        doStream: {
          stream: simulateReadableStream({
            chunks: [
              { type: "stream-start", warnings: [] },
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: "ok" },
              { type: "text-end", id: "t" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: "stop" },
                usage: counts(1, 1),
                providerMetadata: {
                  gateway: {
                    cost: "0.001",
                    surchargeCost: "0.0001",
                    marketCost: "2",
                  },
                },
              },
            ],
          }),
        },
      }),
    });
    await result.consumeStream();
    assert.equal(await result.text, "ok");
  }
  assert.deepEqual(gaps, []);
  const rows = await tracker.costRows(workspaceId);
  assert.equal(
    rows.find((r) => r.id === "direct:0")?.detail?.costUsd,
    "0.0011",
  );
  assert.equal(
    rows.find((r) => r.id === "filtered:0")?.detail?.costUsd,
    "0.000007",
  );
});
