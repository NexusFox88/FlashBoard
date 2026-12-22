export const site = "https://nexusfox88.github.io/FlashBoard/";
export const docs = "https://flashboard.mintlify.app/";
export const repo = "https://github.com/NexusFox88/FlashBoard";
export const title =
  "FlashBoard — Open-source embedded analytics for coding agents";
export const description =
  "Build customer-facing dashboards with Claude Code or Codex. Embed an iframe or React chart, use your own login and review changes in Git.";
export const pages = [
  {
    slug: "multi-tenant-analytics",
    name: "Multi-tenant dashboards",
    goal: "Use your application login",
    intro:
      "Give every customer the same dashboard with a different view of the data. Your backend decides who can see each order.",
    steps: [
      [
        "Start with a known total",
        "Connect a read-only account. Save a dataset with a tenant column and compare one known customer's total with a direct query. Keep connection details on the server.",
      ],
      [
        "Issue the session after login",
        "Resolve the current membership on your server. Use it to sign the tenant filter, dashboard ID, application origin and allowed actions. A browser filter can only narrow that scope.",
      ],
      [
        "Test two accounts",
        "Switch to a second tenant, clear the previous session and check totals, drill-down and CSV. With a summary-only role, verify that a detail request is denied. The local starter has a fixed policy and no login.",
      ],
    ],
    links: [
      ["Connect your existing login", "embedding"],
      ["Run the first dashboard", "first-dashboard"],
      ["Review deployment limits", "readiness"],
    ],
  },
  {
    slug: "react-embedded-analytics",
    name: "React embedded analytics",
    goal: "Embed one chart or a whole view",
    intro:
      "Put a revenue card next to your orders, embed an entire dashboard or render the same metric with your own chart library.",
    steps: [
      [
        "Start with an iframe",
        "For filters, drill-down and CSV in one view, mount a short-lived session URL from your backend. Keep the session URL private. Refresh it before expiry.",
      ],
      [
        "Compose a React page",
        "Use MetricCard, Chart or DataTable from @flash_board/react and import its styles. Mount a single saved chart to query just that chart. Its dashboard still defines the audience.",
      ],
      [
        "Choose your own renderer",
        "For ECharts or a custom table, grant analytics access explicitly. Read analyticsCatalog and queryAnalytics with only authorized metrics and dimensions. Compare the numeric result to the saved chart before switching renderers.",
      ],
    ],
    links: [
      ["React integration", "react-embedding"],
      ["Embed with iframe", "embedding"],
      ["Define semantic metrics", "semantic-views"],
    ],
  },
  {
    slug: "analytics-as-code",
    name: "Analytics as code",
    goal: "Review changes in Git",
    intro:
      "Trace a changed revenue metric to every affected dashboard, preview it for a test tenant and roll back the release together.",
    steps: [
      [
        "Check the impact",
        "Pull the project into a clean directory. Keep credentials and connection mappings outside Git. Run flashboard validate offline, then flashboard plan test against the mapped service to see changed and dependent assets.",
      ],
      [
        "Compare draft and live",
        "Enable project previews on a test instance. Use a scoped developer credential and compare the private draft iframe with the live dashboard for the same test tenant. Do not post preview URLs in pull requests.",
      ],
      [
        "Publish the reviewed revision",
        "Use a separate publisher for the approved digest. If files or the service changed, recompute the plan and obtain fresh review. After publication, check totals and verify rollback using the original release versions.",
      ],
    ],
    links: [
      ["Read the CLI workflow", "cli"],
      ["Preview and roll back", "releases"],
      ["Set up access", "service-credentials"],
    ],
  },
];
