// All transports here return synthetic values. They cannot read live credentials.
import Database from "better-sqlite3";
import {
  ledger,
  langfuseDay,
  liteLLMDay,
  stripePaidCents,
  report,
  clerkIdentity,
  supabaseIdentity,
} from "./adapters.mjs";

const day = "2026-06-11";
export const workspaces = ["Studio North", "Paper Supply"];

function source(tenant, obs, attempts, amount, paid) {
  return {
    project: (date) =>
      langfuseDay(
        {
          origin: "https://project.invalid",
          publicKey: tenant,
          secret: "fixture",
        },
        date,
        async () =>
          Response.json({
            data: [
              {
                time_dimension: day + "T00:00:00Z",
                count_count: attempts,
                sum_totalCost: obs,
              },
            ],
          }),
      ),
    gateway: (date) =>
      liteLLMDay(
        {
          async query(_sql, [team]) {
            if (team !== tenant) throw Error("Unknown team");
            return {
              rows: [{ attempts: String(attempts), amount, complete: true }],
            };
          },
        },
        tenant,
        date,
      ),
    invoice: () =>
      stripePaidCents(
        {
          invoices: {
            async retrieve(id) {
              return {
                id,
                customer: tenant,
                amount_paid: paid,
                livemode: false,
                status: "paid",
                currency: "usd",
              };
            },
          },
        },
        { customer: tenant, invoice: "invoice_" + tenant, live: false },
      ),
  };
}
const bindings = new Map([
  ["north", source("north", 11.25, 3, 11.75, 4900)],
  ["paper", source("paper", 4.75, 1, 5, 1900)],
]);

const identities = [
  () =>
    clerkIdentity(
      async () => ({ sessionId: "login", userId: "alice", orgId: "north" }),
      {
        sessions: {
          getSession: async () => ({
            id: "login",
            status: "active",
            userId: "alice",
            lastActiveOrganizationId: "north",
          }),
        },
        organizations: {
          getOrganizationMembershipList: async () => ({
            data: [
              {
                organization: { id: "north" },
                publicUserData: { userId: "alice" },
              },
            ],
          }),
        },
      },
    ),
  () =>
    supabaseIdentity(
      {
        auth: { getUser: async () => ({ data: { user: { id: "bob" } } }) },
        from: () => ({
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle: async () => ({ data: { tenant: "paper" } }),
        }),
      },
      "fixture",
      "paper",
    ),
];

export async function sample(index) {
  if (index !== 0 && index !== 1) throw Error("Unknown sample");
  const db = new Database(":memory:");
  try {
    const store = ledger(db);
    const atlas = { id: "step_1", day, model: "Atlas" };
    const rate = { input: 4, output: 15 };
    for (let attempt = 0; attempt < 2; attempt++)
      store.record(
        "north",
        atlas,
        { inputTokens: 1_000_000, outputTokens: 400_000 },
        rate,
      );
    store.record(
      "north",
      { id: "step_2", day, model: "Swift" },
      { inputTokens: 500_000, outputTokens: 250_000 },
      { input: 1, output: 4 },
    );
    store.record(
      "paper",
      atlas,
      { inputTokens: 500_000, outputTokens: 200_000 },
      rate,
    );
    return await report(identities[index], store, bindings, day);
  } finally {
    db.close();
  }
}
