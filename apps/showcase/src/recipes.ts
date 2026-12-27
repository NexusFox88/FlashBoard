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
export const recipes = [
  {
    slug: "react-conversion-funnel",
    title: "Count buyers once in a React funnel",
    template: "product-analytics",
    component: "funnel",
    intro:
      "Four people visited. Two signed up. One paid twice. A count of payment events would double the conversion rate.",
    question: "Who passed the previous step?",
    body: "Sort events by timestamp within one observation window. Keep the index of each visitor’s next required step. Advance it only on a match. A second payment does nothing, and a payment recorded before a visit cannot qualify later. Give tied timestamps an explicit order upstream.",
    code: 'import { conversions } from "./components/funnel"\nimport { steps, events } from "./data"\n\nconst result = conversions(steps, events)\nconsole.table(result)',
    check:
      "The rows contain 4, 2 and 1 distinct users. Signup conversion is 2/4. Payment conversion is 1/2. End-to-end conversion is 1/4. Remove all visits and the denominator disappears. Display a dash.",
    edge: "If you need time-to-convert or repeat purchase cycles, define the allowed interval and session key before counting. This example measures one conversion per user.",
  },
  {
    slug: "react-cohort-retention",
    title: "When a retention cell should stay empty",
    template: "product-analytics",
    component: "cohort",
    intro:
      "A zero says that nobody came back. An unfinished observation window cannot support that claim. Render those two cases differently.",
    question: "Has the entire return week elapsed?",
    body: "Bucket each user by the Monday of their first signup in UTC. For Week 1, count distinct original users active in the next Monday-to-Monday interval. Read events strictly before the cutoff. Keep an explicit null until that entire interval is observable.",
    code: 'import { retention } from "./components/cohort"\nimport { activity } from "./data"\n\nfor (const end of ["2026-01-19", "2026-01-26"]) {\n  console.table(retention(activity, end))\n}',
    check:
      "Two people joined the week of January 5. One returned twice in the following week. At January 19 UTC their retention is 1/2. The January 12 cohort is still pending. On January 26 it has a measured 0/1.",
    edge: "Supply complete signup history. If late events arrive, use a cutoff through which ingestion is complete. Otherwise a zero may just be a delayed batch.",
  },
  {
    slug: "react-saas-mrr",
    title: "Separate MRR from cash in a SaaS dashboard",
    template: "saas-revenue",
    component: "saas-overview",
    intro:
      "A $6,240 annual invoice adds $520 to monthly recurring revenue. A chart of paid invoices will show the entire payment in one month.",
    question: "What does one row mean?",
    body: "Use a current snapshot per subscription for MRR and a separate series for cash receipts. Sum active monthly prices and one twelfth of annual prices. Keep cancellations out. The example uses a single currency, no trials and no proration.",
    code: 'import { monthly } from "./components/saas-overview"\nimport { plans } from "./data"\n\nconst mrr = monthly(plans)\nconsole.log(mrr?.total) // 2620',
    check:
      "Select Pro for $1,380 in MRR. Switch to Team for $1,240. The canceled $390 plan contributes nothing. All plans together give $2,620, while June collections total $2,860.",
    edge: "Decide how your business treats discounts, refunds, pauses and FX before adopting this definition. Pass a single current price per ID.",
  },
  {
    slug: "react-echarts-table",
    title: "Switch ECharts to a table without a second query",
    template: "customer-portal",
    component: "result-switch",
    intro:
      "A reader switching from bars to exact values is asking for the same result. Keep the request in the parent and switch only the renderer.",
    question: "Which changes invalidate the result?",
    body: "Install the chart switch in a React app. Supply the current customer’s authorized grouped rows. Keep the same array when switching views. Cancel pending reads and forget the rows when the customer, metric or filter changes.",
    code: 'import { ResultSwitch } from "@/components/result-switch"\n\nexport function Markets() {\n  const rows = [{ name: "US", value: 2600 },\n                { name: "GB", value: 1400 }]\n  return <ResultSwitch label="Sales" rows={rows}\n    dimension="Market" metric="USD" />\n}',
    check:
      "Open the component preview and press Enter on View as table. The data is already present. In the signed-in Next.js example, watch the analytics query count while switching renderers. Filtering US must issue a fresh request.",
    edge: "Keep null values as missing. Avoid charting a truncated group list as a customer total. The accessible table uses the original values.",
    extra: "nextjs-postgres-embedded-analytics/",
  },
  {
    slug: "react-token-cost",
    title: "Keep request retries out of AI usage costs",
    template: "ai-usage",
    component: "usage-analytics",
    intro:
      "A provider can deliver the same event twice. Deduplicate billable requests before grouping tokens by model or estimating cost.",
    question: "Which request should be billed?",
    body: "Use one stable request ID per billable operation. Ignore identical redeliveries. Reject conflicting amounts for the same ID. Price input and output tokens separately at the effective rate per million, then round the displayed sum.",
    code: 'import { meter } from "./meter"\nimport { requests, prices } from "./data"\n\nconst rows = meter(requests, prices)\nconsole.log(rows.length) // 7\nconsole.log(rows.reduce((n, r) => n + r.cost, 0))',
    check:
      "Request r1 has 300,000 input and 50,000 output tokens. At the fictional Swift rates it costs $0.60 + $0.40. Its replay is free. Change the replay’s token count and the calculation stops for reconciliation.",
    edge: "A second model call with a new billable ID is a real charge. For invoices, use exact decimal arithmetic, dated rates and the provider’s separate cached-token rules.",
  },
  {
    slug: "tenant-safe-react-dashboard",
    title: "Move a React dashboard behind your existing login",
    template: "customer-portal",
    component: "dimension-filter",
    intro:
      "A customer selector is useful for a demo. Real accounts need the server to derive tenant scope and revoke old access on account changes.",
    question: "Where is the access decision made?",
    body: "The backend verifies membership and issues a short-lived session for the permitted origin. Keep the Viewer client in the parent. Feed the cards a total from the server and the chart a grouped query. Never infer an order count from the number of markets.",
    code: 'import { createViewerClient } from "@flash_board/client/viewer"\n\nconst client = createViewerClient({ baseUrl, token })\nconst result = await client.queryAnalytics(dashboardId,\n  { viewId, metrics: ["revenue"] }, { signal })\nif (result.truncated) throw Error("Incomplete total")',
    check:
      "Use the Next.js sample for Ada at $4,000, then US at $2,600 and Ben at $9,000. Abort an in-flight request during the switch. After logout, replay the old grant from the correct origin and expect 403.",
    edge: "The public demo bundles synthetic rows. Do not send all customer data to the browser and filter it there. The signed-in downloads demonstrate server checks and filtered CSV separately.",
    extra: "multi-tenant-analytics/",
  },
] as const;
export const pagePaths = [
  ...Object.keys(templates).map((s) => "templates/" + s + "/"),
  ...recipes.map((r) => "learn/" + r.slug + "/"),
];
