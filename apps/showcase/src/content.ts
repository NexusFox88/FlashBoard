export const site = "https://nexusfox88.github.io/FlashBoard/";
export const docs = "https://flashboard.mintlify.app/";
export const repo = "https://github.com/NexusFox88/FlashBoard";
export const title =
  "FlashBoard — Open-source embedded analytics for coding agents";
export const description =
  "Build customer dashboards with Claude Code or Codex. Embed with React or an iframe, keep your existing login and review changes in Git.";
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
    headline: "Embed a PostgreSQL dashboard in Next.js",
    intro:
      "Connect a Next.js App Router project to PostgreSQL. Switch customers and prove both old viewer grants are revoked.",
    film: undefined,
  },
  {
    slug: "headless-embedded-analytics",
    name: "Headless embedded analytics",
    headline: "Headless embedded analytics with React and ECharts",
    intro:
      "Use one governed revenue metric for a custom chart and a table. Count requests and test a forbidden metric.",
    film: undefined,
  },
];
