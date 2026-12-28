import test from "node:test";
import assert from "node:assert/strict";
import { generateText } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import Database from "better-sqlite3";
import {
  clerkIdentity,
  supabaseIdentity,
  stripePaidCents,
  ledger,
} from "../adapters.mjs";

test("AI SDK delivers usage to the recorder", async () => {
  const db = new Database(":memory:");
  const store = ledger(db);
  const model = new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: "text", text: "example" }],
      finishReason: { unified: "stop", raw: "stop" },
      warnings: [],
      usage: {
        inputTokens: { total: 12, noCache: 12, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 4, text: 4, reasoning: 0 },
      },
    }),
  });
  await generateText({
    model,
    prompt: "Local fixture",
    onFinish: ({ totalUsage }) => {
      store.record(
        "studio",
        { id: "step", model: "Atlas", day: "2026-06-11" },
        totalUsage,
        { input: 2, output: 10 },
      );
    },
  });
  assert.equal(store.summarize("studio", "2026-06-11").estimateMicros, 64);
  db.close();
});

test("Supabase JS verifies a viewer and filters both membership keys", async () => {
  const calls = [];
  const client = createClient("https://project.invalid", "fixture", {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { Authorization: "Bearer viewer" },
      fetch: async (url, init) => {
        const u = new URL(url);
        calls.push(u.pathname);
        assert.equal(
          new Headers(init.headers).get("authorization"),
          "Bearer viewer",
        );
        if (u.pathname === "/auth/v1/user") {
          return Response.json({ id: "member" });
        }
        assert.equal(u.searchParams.get("user_id"), "eq.member");
        assert.equal(u.searchParams.get("tenant"), "eq.studio");
        return Response.json([{ tenant: "studio" }]);
      },
    },
  });
  assert.deepEqual(await supabaseIdentity(client, "viewer", "studio"), {
    userId: "member",
    tenant: "studio",
  });
  assert.deepEqual(calls, ["/auth/v1/user", "/rest/v1/memberships"]);
});

test("Clerk Backend fetches the current session and membership", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const u = new URL(input.url ?? input);
    calls.push(u.pathname);
    if (u.pathname === "/v1/sessions/sess_1")
      return Response.json({
        object: "session",
        id: "sess_1",
        status: "active",
        user_id: "user_1",
        last_active_organization_id: "org_1",
      });
    assert.equal(u.pathname, "/v1/organizations/org_1/memberships");
    assert.equal(u.searchParams.get("user_id"), "user_1");
    return Response.json({
      total_count: 1,
      data: [
        {
          id: "orgmem_1",
          object: "organization_membership",
          organization: { id: "org_1", object: "organization" },
          public_user_data: { user_id: "user_1" },
        },
      ],
    });
  });
  const { createClerkClient } = await import("@clerk/backend");

  const clerk = createClerkClient({
    secretKey: "synthetic",
    apiUrl: "https://clerk.invalid",
  });
  const auth = async () => ({
    userId: "user_1",
    orgId: "org_1",
    sessionId: "sess_1",
  });
  assert.deepEqual(await clerkIdentity(auth, clerk), {
    tenant: "org_1",
    userId: "user_1",
  });
  assert.equal(calls.length, 2);
});

test("Stripe Node requests one invoice and verifies the customer", async () => {
  const stripe = new Stripe("synthetic", {
    maxNetworkRetries: 0,
    httpClient: Stripe.createFetchHttpClient(async (url) => {
      assert.equal(new URL(url).pathname, "/v1/invoices/in_1");
      return Response.json({
        id: "in_1",
        customer: "cus_1",
        status: "paid",
        amount_paid: 4999,
        currency: "usd",
        livemode: false,
      });
    }),
  });
  assert.equal(
    await stripePaidCents(stripe, {
      invoice: "in_1",
      customer: "cus_1",
      live: false,
    }),
    4999,
  );
});
