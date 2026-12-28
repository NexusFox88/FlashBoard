export const tools = {
  playground: [
    "Analytics playground",
    "Turn a table into a chart. Paste query results, choose a measure and take the result back to your app.",
  ],
  "json-to-chart": [
    "JSON to chart",
    "Inspect a JSON array, pick a numeric field and compare categories without uploading your records.",
  ],
  "csv-to-dashboard": [
    "CSV to dashboard",
    "Explore a CSV export, check its totals and download a dashboard definition for a registered dataset.",
  ],
  "ai-usage-dashboard": [
    "AI usage dashboard generator",
    "Break down model usage in your browser. Verify counts before turning usage into customer-facing reports.",
  ],
  "react-chart-generator": [
    "React chart generator",
    "Build a chart from your own rows and export React code for your existing application.",
  ],
} as const;
export type Mode = keyof typeof tools;
export function toolPath(id: Mode) {
  return id === "playground" ? "playground/" : "tools/" + id + "/";
}
export const sources = [
  {
    id: "vercel-ai-sdk",
    name: "Vercel AI SDK",
    title: "Count model calls once, even after a retry",
    description:
      "Record usage at the step boundary. A streamed response can include several model calls, and the same event can arrive twice.",
    scope: "Workspace and step",
    metric: "Accepted tokens",
    test: "Replay a step with the same ID. The token total must stay flat. Reuse that ID in a second workspace and count it there.",
    pitfall:
      "Adding totalUsage to the same response’s step counts doubles the charge. Pick one unit of work and keep a stable ID for retries.",
    ref: "https://ai-sdk.dev/docs/ai-sdk-core/generating-text",
    next: "learn/react-token-cost/",
  },
  {
    id: "langfuse",
    name: "Langfuse",
    title: "Reconcile daily model usage",
    description:
      "Compare a workspace ledger with a dedicated Langfuse project. Keep the difference visible when late observations change the reporting day.",
    scope: "Project and UTC day",
    metric: "Observed cost",
    test: "Choose one closed day and the same project in both systems. Check the request set before comparing prices. Repeat with a missing observation.",
    pitfall:
      "A shared project total can include other customers. Bind one project to the workspace on your server or omit the value.",
    ref: "https://langfuse.com/docs/observability/features/token-and-cost-tracking",
    next: "templates/ai-usage/",
  },
  {
    id: "litellm",
    name: "LiteLLM",
    title: "Show gateway spend to the right team",
    description:
      "Use the LiteLLM team linked to a signed-in workspace to separate customer usage from gateway-wide spend. Keep admin credentials on the server.",
    scope: "Gateway team",
    metric: "Reported spend",
    test: "Return a second team in the spend log fixture. Its amount must never appear in the selected workspace, including after export.",
    pitfall:
      "An API key label can recur across organizations. Grouping by label before checking the team loses the authorization boundary.",
    ref: "https://docs.litellm.ai/docs/proxy/cost_tracking",
    next: "multi-tenant-analytics/",
  },
  {
    id: "supabase",
    name: "Supabase",
    title: "Resolve workspace access before reading usage",
    description:
      "Connect Supabase Auth to a React usage page. Resolve membership under the viewer’s permissions before selecting a customer ledger.",
    scope: "User and membership",
    metric: "Accessible rows",
    test: "Keep the user signed in, remove the team membership and request the report again. Reject the request before reading usage.",
    pitfall:
      "A server client with elevated privileges can bypass row policies. Use the viewer’s identity for the membership check.",
    ref: "https://supabase.com/docs/guides/database/postgres/row-level-security",
    next: "supabase-embedded-analytics/",
  },
  {
    id: "clerk",
    name: "Clerk",
    title: "Switch organizations without stale totals",
    description:
      "Bind each Clerk report to the signed-in organization. Clear the previous result on switch and ignore responses that arrive out of order.",
    scope: "Active organization",
    metric: "Workspace usage",
    test: "Delay the first workspace response. Switch to a different organization. Resolve the delayed response and check both the visible total and the CSV.",
    pitfall:
      "Updating the organization label does not cancel an old fetch. Scope cached results by organization and discard responses from older sessions.",
    ref: "https://clerk.com/docs/guides/organizations/overview",
    next: "learn/tenant-safe-react-dashboard/",
  },
  {
    id: "stripe",
    name: "Stripe",
    title: "Keep paid invoices separate from model cost",
    description:
      "Give customers an invoice amount alongside usage. A subscription, discounts and taxes can all change the amount paid without changing token counts.",
    scope: "Customer and currency",
    metric: "Invoice paid",
    test: "Check the invoice customer, status and currency. Compare with a different customer and an unpaid invoice. Neither belongs in the paid USD figure.",
    pitfall:
      "Token estimates are a cost to the provider. Never use them as proof of an amount charged to the customer.",
    ref: "https://docs.stripe.com/api/invoices/object",
    next: "learn/react-saas-mrr/",
  },
];
export const choices = [
  {
    id: "metabase",
    name: "Metabase",
    theme: "Locked parameters",
    path: "Signed guest embed",
    fit: "You already maintain Metabase questions and want customers to see the same dashboards without a second login.",
    mechanism:
      "Your server signs a locked customer parameter. Map it to each card that must be scoped. A visible dashboard filter alone is editable.",
    check:
      "Add one new card without the customer mapping to an isolated fixture. Make the test fail if another tenant’s sentinel value appears.",
    trade:
      "Guest embeds are available across plans. Open Source and Starter display Metabase branding. Check the plan for other embedding modes.",
    ref: "https://www.metabase.com/docs/latest/embedding/guest-embedding",
    price: "https://www.metabase.com/pricing/",
  },
  {
    id: "embeddable",
    name: "Embeddable",
    theme: "Model security",
    path: "Security context",
    fit: "Designers and engineers want to use custom components in a shared dashboard builder.",
    mechanism:
      "Your backend passes securityContext when requesting a token. With SQL-based security, models use that context to limit data.",
    check:
      "Query two models that represent the same customer under different column names. Repeat with the tenant field missing and require a closed failure.",
    trade:
      "Embeddable describes a flat monthly subscription. Confirm the deployment and support terms for your project.",
    ref: "https://docs.embeddable.com/data-modeling/row-level-security/sql-based-security",
    price: "https://embeddable.com/pricing",
  },
  {
    id: "cube",
    name: "Cube",
    theme: "Shared metric policies",
    path: "Semantic model",
    fit: "Multiple applications and BI tools need the same modeled metrics, joins and access policies.",
    mechanism:
      "Cube reads verified claims into a security context. Model policies can restrict rows and visibility across consumers.",
    check:
      "Run the same metric through two API clients with different tenant claims. Verify that adding a dimension cannot expose forbidden members.",
    trade:
      "Cube Core is a standalone open-source semantic layer. Budget separately for a UI or the hosted product and its embedding plan.",
    ref: "https://docs.cube.dev/docs/data-modeling/access-control/context",
    price: "https://cube.dev/pricing",
    extra: "https://github.com/cube-js/cube",
  },
  {
    id: "lightdash",
    name: "Lightdash",
    theme: "Signed content",
    path: "Embed token",
    fit: "Your team already maintains Lightdash dashboards and wants to reuse their metrics and exploration workflow.",
    mechanism:
      "The backend signs an embed token identifying the content and viewer context. Check how user attributes restrict the underlying model in your setup.",
    check:
      "Change an attribute between sessions. Check that drill results and downloads respect the new access scope and test an expired link.",
    trade:
      "The pricing page lists iframe and React SDK embedding as an add-on. Estimate chart loads for your actual dashboard and refresh cadence.",
    ref: "https://docs.lightdash.com/embed/reference",
    price: "https://www.lightdash.com/pricing",
  },
  {
    id: "superset",
    name: "Apache Superset",
    theme: "Guest access",
    path: "Guest token + RLS",
    fit: "You operate Superset and want to publish analyst-built dashboards inside an existing web app.",
    mechanism:
      "Enable the embedded SDK, authorize the host domain and issue guest tokens from your backend. Restrict resources and pass applicable row-level rules.",
    check:
      "Issue a token for a single dashboard. Test another dashboard ID, an unapproved origin and a row from another organization independently.",
    trade:
      "The repository uses Apache 2.0. Include the Superset deployment, metadata database, upgrades and token service in operating costs.",
    ref: "https://superset.apache.org/user-docs/using-superset/embedding/",
    price: "https://github.com/apache/superset",
  },
  {
    id: "in-house",
    name: "In-house SQL",
    theme: "Application checks",
    path: "Bound SQL",
    fit: "One team owns a small set of stable reports and already has authorization, SQL review and UI conventions.",
    mechanism:
      "Bind the verified workspace in every query. Keep exports and chart requests on the same filtering path. Own session invalidation and migration tests.",
    check:
      "Change gross revenue to net. Count each query, export, test and component that needs to change. Repeat with a second report.",
    trade:
      "The direct SQLite implementation in our paired exercise needed no extra analytics service. Compare review and maintenance time separately from generation time.",
    ref: "https://github.com/NexusFox88/FlashBoard/tree/main/examples/build-vs-embed",
    price: "https://nexusfox88.github.io/FlashBoard/build-vs-embed.json",
  },
];
export const modes = Object.keys(tools) as Mode[];
export const sections = {
  "tools/": [
    "Free chart tools",
    "Start with data you already have. Everything you paste stays in this browser until you choose to export it.",
  ],
  "integrations/": [
    "Customer usage integrations",
    "Follow one workspace from login to model calls, provider spend and the invoice your customer paid.",
  ],
  "compare/": [
    "Choosing embedded analytics",
    "Start with the work your team already owns. Then test how each option handles the same change in access.",
  ],
  "solutions/": [
    "What are you building?",
    "Choose an engineering task. Each example includes a result you can check before connecting your own system.",
  ],
  "media/": [
    "FlashBoard in action",
    "Watch the product run, download a diagram or inspect an example at full size.",
  ],
};
