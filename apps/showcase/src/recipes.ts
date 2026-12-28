import type { ReportId } from "../../../examples/starters/report";
export const templates = {
  "saas-revenue": [
    "SaaS revenue dashboard",
    "Track recurring revenue alongside paid receipts. Select Pro to see why annual prepayments and monthly revenue tell different stories.",
    "Choose Pro. The $860 monthly contract and $6,240 annual contract contribute $1,380 in MRR. June receipts are $1,540.",
    "saas-overview",
    "comparison-card",
  ],
  "product-analytics": [
    "Product analytics dashboard",
    "Follow a visitor from first visit to payment. Move the observation date to see when a retention rate becomes measurable.",
    "Select Jan 19. One of two users returned. Move to Jan 26 and the second group changes from Pending to 0%.",
    "funnel",
    "cohort",
  ],
  "ai-usage": [
    "AI usage dashboard for React",
    "Compare requests, tokens and spend by model. The example uses a week of synthetic traffic and fictional input and output prices.",
    "Select Swift. Four distinct requests use 2,770,000 tokens and cost $8.36. The repeated delivery of r1 contributes once.",
    "usage-analytics",
    "breakdown",
  ],
  "customer-portal": [
    "Multi-tenant dashboard for React",
    "Explore a customer's orders by market. Start with public fixtures, then run the signed-in app to test access, export and revocation.",
    "Choose Ada and US to see $2,600. Open the order amounts for $1,600 and $1,000. Switch to Ben for $9,000 across all markets.",
    "sales-analytics",
    "drilldown-drawer",
  ],
} as const;
// The shadcn registry ships the UI alone. The website also links to the server examples.
export const pageSummaries: Partial<Record<keyof typeof templates, string>> = {
  "ai-usage":
    "Compare requests, tokens and spend by model with synthetic data. Then reconcile a day of AI usage against Langfuse in the Next.js example.",
  "customer-portal":
    "Switch customers in a React dashboard. Test late responses here, then verify tenant isolation with Clerk Organizations, Next.js and PostgreSQL.",
};
export const recipes = [
  {
    slug: "react-token-cost",
    topic: "AI usage",
    title: "Eight events, seven requests, one extra dollar",
    intro:
      "The usage chart says $20.86. The request log says $19.86. A single repeated event explains the difference. Here’s how to find it before you change a price.",
    template: "ai-usage",
    component: "usage-analytics",
    heading: "What did the provider actually bill?",
    opening:
      "Start with the smallest discrepancy. In this sample, request r1 used 300,000 input tokens and 50,000 output tokens. At $2 and $8 per million respectively, that’s $0.60 for input and $0.40 for output. The next event has the same ID, model, day and counts. Adding it again would charge the customer another dollar.",
    experiment:
      "Change the second delivery. An identical replay leaves the total alone. A new billable call adds a dollar. A revision needs a decision.",
    method: "Keep the request ID until the last possible moment",
    explanation:
      "A daily total loses the evidence you need to tell those cases apart. First reconcile finalized calls inside one tenant and provider. Then apply the rate for each model and sum the unrounded costs. If your provider reuses IDs across projects, include the project in that key.",
    code: `import { meter } from "./meter"
import { requests, prices } from "./data"

const calls = meter(requests, prices)
const usd = calls.reduce((n, call) => n + call.cost, 0)
console.log(calls.length, usd.toFixed(2)) // 7 "19.86"

const extra = requests.map((r, i) => i === 1 ? { ...r, id: "r8" } : r)
const changed = meter(extra, prices)
if (calls.length !== 7 || changed.length !== 8 ||
    Math.abs(changed.reduce((s, r) => s + r.cost, 0) - usd - 1) > 1e-9)
  throw Error("A new request should add exactly one dollar")`,
    check:
      "Choose Swift in the full dashboard. Four calls account for 2.3 million input tokens and 470,000 output tokens. That gives $4.60 + $3.76 = $8.36. Atlas contributes the remaining $11.50.",
    challenge: [
      "What if the provider rounds each line?",
      "Try 100 calls at $0.004 each. Rounding every call to cents yields $0.00. Rounding the batch yields $0.40. Those same requests can reconcile at the token level yet disagree at the invoice level. Check the invoice’s rounding boundary before blaming a missing event. The sample uses fictional rates and rounds only the displayed total.",
    ],
    edgeTitle: "When the invoice still disagrees",
    edge: "Check the effective date of each rate and whether the provider meters cached input, tools or reasoning separately. The example uses fictional, constant prices. For invoice reconciliation, use the provider’s billing units and exact decimal arithmetic. Never merge two real calls just because their prompts match.",
  },
  {
    slug: "tenant-safe-react-dashboard",
    topic: "Tenant isolation",
    template: "customer-portal",
    component: "sales-analytics",
    title: "When the previous customer’s orders arrive late",
    intro:
      "Ada filters her dashboard to $2,600 in US orders. She switches workspaces. For a moment, Ben’s name sits above Ada’s revenue. Both queries may have passed every authorization check.",
    heading: "The dangerous interval is between two renders",
    opening:
      "The account picker updates immediately. The orders request takes longer. If a component keeps the previous result until the new one arrives, the heading and the data describe different customers. A late response can bring the old rows back even after the new query finishes.",
    experiment:
      "Follow a request across the switch. The figures use synthetic orders. While the scopes disagree, there should be no amount to read or export.",
    method: "Carry the scope that started the request",
    explanation:
      "Your server checks membership on every request and returns only the authorized rows. In React, capture a fresh scope key when starting a read. Keep it attached to the result. Never relabel an old response with the account that happens to be active when it resolves.",
    code: `import { MultiTenantDashboard } from "@/components/multi-tenant-dashboard"
import "@/components/report.css"

export function Orders() {
  const previous = {
    scopeKey: "ada-1",
    orders: [{ id: "A1", market: "US", amount: 1600 }],
  }
  return <MultiTenantDashboard
    scopeKey="ben-2" snapshot={previous} />
}`,
    check:
      "This renders a waiting message. In the customer portal, select US, pause responses and switch to Ben. Ada’s $2,600 and the detail drawer should disappear. Resume responses and check that Ben has $9,000 across all markets. Sign out and confirm the rows disappear again.",
    challenge: [
      "Switch back before the first request finishes",
      "Try Ada → Ben → Ada with the first response still in flight. Comparing only the name now admits an old result. Allocate a fresh scope key on each transition, even when returning to the same account. Resolve the first promise last and assert that its order IDs never appear. The selector above models a single switch. Test the access decision separately with the signed-in Next.js project.",
    ],
    edgeTitle: "A hidden row can still leak through an export",
    edge: "The scope key only protects the display. Rotate it on login, workspace and permission changes, including a return to the same workspace. Cancel superseded requests and ignore late completions. Clear the snapshot on denial. In the signed-in app, revoke access and retry the export with the old session. Expect a rejection even if the browser kept the URL.",
    extra: "multi-tenant-analytics/",
    more: "Test revocation with a signed session",
  },
  {
    slug: "react-saas-mrr",
    topic: "Subscription revenue",
    template: "saas-revenue",
    component: "saas-overview",
    title: "Why June cash is $240 higher than MRR",
    intro:
      "June receipts came to $2,860. The active subscriptions on the same dashboard add up to $2,620 a month. You can reconcile the gap without touching either formula.",
    heading: "One number has a date. The other covers a month.",
    opening:
      "The Pro plan has two active contracts. The first costs $860 a month. The second costs $6,240 a year, or $520 a month. At the end of June the pair contributes $1,380 to monthly recurring revenue, regardless of when either customer last paid.",
    experiment:
      "Inspect each plan separately. The contract snapshot and the receipts ledger are independent inputs.",
    method: "Give each series its own source",
    explanation:
      "Use a snapshot with one current price per subscription for MRR. Normalize annual prices to a month and exclude inactive subscriptions. Separately, group settled receipts by payment date. Joining the two tables before summing can repeat a subscription once per payment.",
    code: `import { monthly } from "./components/saas-overview"
import { plans, receipts } from "./data"

const mrr = monthly(plans)?.total
const june = receipts.reduce((n, p) => n + p.amounts[5], 0)
console.log(mrr, june) // 2620 2860

const stale = monthly(plans.map(p => ({ ...p, active: true })))
if (mrr !== 2620 || june !== 2860 || stale?.total !== 3010)
  throw Error("Check subscription status and billing interval")`,
    check:
      "Pro collected $1,540, a $160 difference. Team collected $1,320 against $1,240 in active monthly contracts, another $80. Together they explain the $240 difference by plan. The inactive $390 Team contract contributes nothing.",
    challenge: [
      "A second error can hide the first",
      "Leave the inactive $390 contract in MRR. The estimate rises from $2,620 to $3,010, turning a $240 cash surplus into a $150 shortfall. An annual prepayment and a stale status can offset one another. Reconcile each subscription ID against the active snapshot before comparing plan totals.",
    ],
    edgeTitle: "What the chart cannot tell you",
    edge: "These totals locate the gap. They cannot tell you which invoice caused it. To explain a prepayment, credit or refund, drill into a ledger with invoice IDs and service dates. Keep a separate rule for recognized revenue.",
  },
  {
    slug: "react-cohort-retention",
    topic: "Retention",
    template: "product-analytics",
    component: "cohort",
    title: "The difference between zero retention and a week that hasn’t ended",
    intro:
      "The January 12 cohort has no recorded returns. On January 19 its week-one retention is unknown. On January 26 the same events support a measured zero.",
    heading: "Draw the window before counting returns",
    opening:
      "Group each person by the Monday of their first signup in UTC. The January 12 cohort can return during the week beginning January 19. The observation window closes at midnight on January 26. An event exactly at that boundary belongs to the next week.",
    experiment:
      "Move the data cutoff by one week. The sample has the same five events at both cutoffs.",
    method: "Make the missing value part of the result",
    explanation:
      "Wait until the full return week is observable before computing the rate. Preserve a missing count as null all the way to the renderer. A zero filled in by a formatter can create a false drop in the newest column of a heatmap.",
    code: `import { retention } from "./components/cohort"
import { activity } from "./data"

for (const end of ["2026-01-19", "2026-01-26"]) {
  const jan12 = retention(activity, end)
    .find(group => group.start === "2026-01-12")
  console.log(jan12?.retained) // null, then 0
  const expected = end === "2026-01-19" ? null : 0
  if (jan12?.retained !== expected) throw Error("Check cutoff")
}`,
    check:
      "The January 5 cohort has two members. One came back twice. At either cutoff, that is one returning person out of two, or 50%. The January 12 cohort has one member. Only at the second cutoff can you report 0 of 1.",
    challenge: [
      "What happens to the combined rate?",
      "Exactly one person returns in both views. On January 19 only the January 5 group is eligible, so one of two has returned. A week later the denominator grows to three and the rate falls to 33.3%. Averaging the two cohort percentages would give 25%. Weight by eligible signups when you want a person-level rate.",
    ],
    edgeTitle: "Use the last complete batch",
    edge: "If events arrive two days late, the wall clock overstates what you know. Use the latest complete ingestion boundary. Include signup history from before the selected range so returning customers do not silently become new signups.",
  },
  {
    slug: "react-conversion-funnel",
    topic: "Conversion",
    template: "product-analytics",
    component: "funnel",
    title: "Three payments and just one converted visitor",
    intro:
      "Four people visited. Two signed up. The event log includes three payments. Depending on what you count, the dashboard can show 75%, 50% or 25%.",
    heading: "Write down the sequence for each person",
    opening:
      "A visits, signs up and pays twice. B visits and signs up. C only visits. D has a payment before a visit and never signs up. Only A completes Visit → Signup → Pay in that order. A’s second payment matters for revenue, but adds no new buyer.",
    experiment:
      "Remove the repeat purchase or the early payment. Neither changes the number of people who completed the funnel.",
    method: "Advance one step at a time",
    explanation:
      "Sort events by event time. For each person, remember the next step they need. Advance only when a matching event arrives. If two events have the same timestamp, use a stable source sequence to break the tie before passing them to the function.",
    code: `import { conversions } from "./components/funnel"
import { steps, events } from "./data"

const stages = conversions(steps, events)
const pay = stages[2]
console.log(pay.count, pay.step, pay.total) // 1 50 25

const afterVisit = events.map(e => e.user === "D" && e.step === "Pay"
  ? { ...e, at: "2026-01-05T10:00:00.000Z" } : e)
const full = [...afterVisit,
  { user: "D", step: "Signup", at: "2026-01-05T09:00:00.000Z" }]
if (conversions(steps, afterVisit)[2].total !== 25 ||
    conversions(steps, full)[2].total !== 50)
  throw Error("Check ordering and missing stages")`,
    check:
      "Three payment events divided by four visitors yields 75%, which mixes units. One buyer divided by two signups gives 50% signup-to-payment conversion. One buyer divided by all four visitors gives 25% end-to-end conversion. Label the denominator next to each rate.",
    challenge: [
      "A passing total can conceal a broken sequence",
      "Visitor D pays before visiting. Move that payment after the visit. Conversion still stays at 25% because D never signed up. Insert a signup between those two events and conversion rises to 50%. This mutation tests ordering and stage membership separately. Counting distinct payers would miss the distinction.",
    ],
    edgeTitle: "When the denominator disappears",
    edge: "An empty visit set has no conversion rate. Show a dash and keep the count visible. If a customer can convert once per checkout, group events by checkout ID instead. Define the time allowed between steps before comparing periods.",
  },
  {
    slug: "react-echarts-table",
    topic: "React and ECharts",
    template: "customer-portal",
    component: "result-switch",
    title: "Why switching a chart to a table should cost zero queries",
    intro:
      "A customer wants the exact values behind two bars. A second query adds latency and can return different numbers if an order lands between views.",
    heading: "Give the chart and table the same rows",
    opening:
      "Ada has three orders, grouped into two markets. The US bar represents $1,600 and $1,000. The GB bar represents $1,400. The corresponding table should have two rows. Showing all three orders would be a drilldown and would require a different permission check.",
    experiment:
      "Switch views with the keyboard. Both views read the same two local groups. The signed-in example below lets you check the network behavior.",
    method: "Keep the request above the view switch",
    explanation:
      "In a React project with shadcn, install the result switch. The parent owns the request, loading state and authorized grouped rows. Give the renderer a label, the dimension and the unit. Keep presentation state out of the data request key.",
    code: `import { ResultSwitch } from "@/components/result-switch"

export function Markets() {
  const rows = [
    { name: "US", value: 2600 },
    { name: "GB", value: 1400 },
  ]
  return <ResultSwitch label="Sales" rows={rows}
    dimension="Market" metric="USD" />
}`,
    check:
      "In the signed-in Next.js example, clear the network log after loading the chart. Toggle the table twice. The number of analytics queries should stay fixed. Filter to US and expect a fresh query. That action changes which rows belong in the result.",
    challenge: [
      "Can the counter miss a second request?",
      "Yes. A service cache might answer two HTTP requests with one database call. Conversely, a single request can issue several statements. Count analytics requests in the browser as well as matching statements in PostgreSQL. Keep a filter change as a positive control so a broken counter cannot produce a convincing row of zeros.",
    ],
    edgeTitle: "When a switch really does need more data",
    edge: "A top-ten chart cannot supply a full export. If the result is truncated, label its coverage. Ask the server for an authorized export or a paginated result. Keep missing measures distinct from numeric zero in both views.",
    extra: "nextjs-postgres-embedded-analytics/",
    more: "Check the signed-in Next.js example",
  },
] as const;
export const pagePaths = [
  ...Object.keys(templates).map((s) => "templates/" + s + "/"),
  ...recipes.map((r) => "learn/" + r.slug + "/"),
];
