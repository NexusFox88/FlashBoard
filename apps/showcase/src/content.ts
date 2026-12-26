export const site = "https://nexusfox88.github.io/FlashBoard/";
export const docs = "https://flashboard.mintlify.app/";
export const repo = "https://github.com/NexusFox88/FlashBoard";
export const title =
  "FlashBoard — Open-source embedded analytics for coding agents";
export const description =
  "FlashBoard is open-source embedded analytics for SaaS. Build dashboards with Codex or Claude Code, test revenue before publishing, and embed with React or an iframe using your own login.";
export const pages = [
  {
    slug: "multi-tenant-analytics",
    name: "Multi-tenant dashboards",
    headline: "How to revoke access to a multi-tenant embedded dashboard",
    film: "revoke",
    intro:
      "Can an open dashboard still read orders after a role change? Test tenant isolation, CSV exports and session revocation in a working SQLite app.",
  },
  {
    slug: "react-embedded-analytics",
    name: "React embedded analytics",
    headline:
      "Embed a single React chart without an iframe and count its queries",
    film: "one-chart",
    intro:
      "How many requests does one embedded React chart make? Measure the metadata read, chart query and filter update in a working four-chart example.",
  },
  {
    slug: "analytics-as-code",
    name: "Analytics as code",
    headline: "Review a shared revenue metric in Git before publishing it",
    film: "metric-review",
    intro:
      "One refund calculation changes two embedded dashboards. Compare live and draft revenue, test stale approvals and roll back the release.",
  },
  {
    slug: "build-vs-embed",
    name: "Build or embed?",
    headline:
      "Should you build embedded analytics with Codex or add a service?",
    film: "build-vs-embed",
    intro:
      "We tried direct SQL and FlashBoard behind the same iframe. Compare the code, filtered exports, logout checks and cost of a metric change.",
  },
  {
    slug: "embedded-analytics-mcp",
    name: "MCP for embedded analytics",
    headline: "An MCP server for embedded analytics",
    intro:
      "Connect Codex or Claude Code to your database. Build a customer dashboard, verify a metric and embed a tenant-scoped chart.",
    film: undefined,
  },
  {
    slug: "nextjs-postgres-embedded-analytics",
    name: "Next.js and PostgreSQL",
    headline: "Embed a multi-tenant PostgreSQL dashboard in Next.js",
    intro:
      "Use your existing login in a Next.js App Router route. Filter PostgreSQL orders per tenant and verify that logout revokes both views.",
    film: undefined,
  },
  {
    slug: "headless-embedded-analytics",
    name: "Headless embedded analytics",
    headline: "React and ECharts: one query, two views",
    intro:
      "Install the React component. Switch from ECharts to an HTML table without another query, then verify the SQL count in PostgreSQL.",
    film: undefined,
  },
  {
    slug: "supabase-embedded-analytics",
    name: "Supabase Auth and RLS",
    headline: "Embed customer analytics with Supabase Auth and RLS",
    intro:
      "Verify a Supabase login in Next.js, look up the team under row-level security and test access after a membership is removed.",
    film: undefined,
  },
  {
    slug: "recharts-embedded-dashboard",
    name: "Recharts and PostgreSQL",
    headline: "Build a Recharts dashboard from PostgreSQL",
    intro:
      "Render monthly revenue from a saved query. Filter by market and switch to a table in React without another request.",
    film: undefined,
  },
  {
    slug: "shadcn-dashboard-template",
    name: "shadcn/ui dashboard template",
    headline: "A shadcn/ui dashboard starter for Next.js",
    intro:
      "Start with a responsive Card, Chart and Table. Deploy a public preview or run the Supabase-backed Next.js project locally.",
    film: undefined,
  },
  {
    slug: "open-source-embedded-analytics",
    name: "Compare embedded BI tools",
    headline: "Open-source embedded analytics for SaaS",
    intro:
      "Compare FlashBoard, Metabase and Apache Superset for customer dashboards. Choose between an iframe, a React component and your own chart UI.",
    film: undefined,
  },
  {
    slug: "testing-embedded-analytics",
    name: "Test dashboard metrics",
    headline: "Test an AI-generated dashboard before customers see it",
    intro:
      "A pending refund puts the wrong total on three charts. See Codex fix the formula, then test both tenants and block an outdated approval.",
    film: "revenue-guard",
  },
  {
    slug: "embedded-analytics-observability",
    name: "Trace dashboard requests",
    headline: "Debug an embedded dashboard with one request ID",
    intro:
      "A customer reports a discrepancy just before a restart. Match its request ID to a retained event, replay an interrupted page and handle missing records.",
    film: undefined,
  },
];
